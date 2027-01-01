import { and, eq, inArray, ne, or } from 'drizzle-orm';
import {
  buildings,
  tradeOfferLines,
  tradeOffers,
  type Transaction,
  type TradeOfferLineRow,
  type TradeOfferRow,
  type TradeStatus,
} from '@vanguard/db';
import {
  assetName,
  instanceTransferEntries,
  isMoney,
  transferEntries,
  type JournalEntry,
} from '@vanguard/game-engine';
import { findPlayerAccountId, getBalances } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { deposit, loadVaults, preferring } from '../bank/accounts';
import type { GameContext } from '../context';
import { remember } from '../world/memory';
import { publishToPlayer, publishToWorld } from '../realtime/publish';

/**
 * Closing trade offers (spec 10.2). What is offered sits in the offer's escrow
 * account; every way of ending an offer other than acceptance gives it back.
 * This module is deliberately small: the destruction of a building uses it too.
 */

/** A readable list such as "50 × Iron, a Mine". */
export function describeLines(
  ctx: GameContext,
  lines: readonly Pick<TradeOfferLineRow, 'assetDefinitionId' | 'quantity' | 'assetInstanceId'>[],
): string {
  const totals = new Map<string, number>();
  for (const l of lines) {
    totals.set(l.assetDefinitionId, (totals.get(l.assetDefinitionId) ?? 0) + l.quantity);
  }
  if (totals.size === 0) return 'nothing';
  return [...totals].map(([id, n]) => `${n} × ${assetName(ctx.definitions, id)}`).join(', ');
}

export const loadLines = (tx: Transaction, offerId: string): Promise<TradeOfferLineRow[]> =>
  tx
    .select()
    .from(tradeOfferLines)
    .where(eq(tradeOfferLines.tradeOfferId, offerId))
    .orderBy(tradeOfferLines.id);

/** Locks an offer for update. */
export async function lockOffer(
  tx: Transaction,
  worldId: string,
  offerId: string,
): Promise<TradeOfferRow | undefined> {
  const [offer] = await tx
    .select()
    .from(tradeOffers)
    .where(and(eq(tradeOffers.id, offerId), eq(tradeOffers.worldId, worldId)));
  return offer;
}

/** Tells whoever can see an offer to reload it: its two sides, or everyone. */
export async function announceTrade(
  tx: Transaction,
  offer: Pick<TradeOfferRow, 'id' | 'worldId' | 'sellerPlayerId' | 'recipientPlayerId'>,
): Promise<void> {
  if (offer.recipientPlayerId === null) {
    await publishToWorld(tx, offer.worldId, 'world.trade.changed', { tradeId: offer.id });
    return;
  }
  for (const playerId of [offer.sellerPlayerId, offer.recipientPlayerId]) {
    await publishToPlayer(tx, playerId, 'player.trade.changed', { tradeId: offer.id });
  }
}

/** Marks an open offer as closed and tells those who saw it. Moves nothing. */
export async function markClosed(
  tx: Transaction,
  offer: TradeOfferRow,
  status: Exclude<TradeStatus, 'open'>,
  /** Game time, ms. */
  at: number,
  reason: string | null = null,
): Promise<void> {
  await remember(
    tx,
    tradeOffers,
    tx
      .update(tradeOffers)
      .set({ status, closedAt: new Date(at), closedReason: reason })
      .where(eq(tradeOffers.id, offer.id))
      .returning(),
  );
  await announceTrade(tx, offer);
}

/** Ends an open offer without a trade: everything goes back where it came from. */
export async function returnOffer(
  ctx: GameContext,
  tx: Transaction,
  offer: TradeOfferRow,
  status: 'cancelled' | 'declined' | 'expired' | 'void',
  /** Game time, ms. */
  at: number,
  reason: string | null = null,
): Promise<void> {
  const { worldId, sellerPlayerId, escrowAccountId } = offer;
  const lines = (await loadLines(tx, offer.id)).filter((l) => l.side === 'offer');
  const sellerAccountId = await findPlayerAccountId(tx, worldId, sellerPlayerId);
  if (!sellerAccountId) throw new Error(`Seller of offer ${offer.id} has no account`);

  const vaults = await loadVaults(ctx.definitions, tx, worldId, sellerPlayerId, at);
  const store = await goodsHome(tx, offer);
  const goodsAccountId = store?.accountId ?? sellerAccountId;
  const sources = lines.flatMap((l) =>
    ctx.definitions.units.has(l.assetDefinitionId) && l.buildingId ? [l.buildingId] : [],
  );
  const inventories = new Map(
    sources.length === 0
      ? []
      : (
          await tx
            .select({ id: buildings.id, accountId: buildings.inventoryAccountId })
            .from(buildings)
            .where(inArray(buildings.id, sources))
        ).map((b) => [b.id, b.accountId]),
  );

  const entries: JournalEntry[] = lines.flatMap((l) => {
    if (l.assetInstanceId) {
      return instanceTransferEntries(
        escrowAccountId,
        // Buildings are always in the main account of their owner.
        ctx.definitions.buildings.has(l.assetDefinitionId) ? sellerAccountId : goodsAccountId,
        l.assetDefinitionId,
        l.assetInstanceId,
      );
    }
    if (isMoney(ctx.definitions, l.assetDefinitionId)) {
      const accounts = preferring(vaults, offer.moneyAccountId);
      return deposit(ctx.definitions, accounts, l.quantity, escrowAccountId, 'exceed');
    }
    // Units go back into the building they were taken from, goods into their store.
    const home = ctx.definitions.units.has(l.assetDefinitionId)
      ? inventories.get(l.buildingId ?? '')
      : goodsAccountId;
    if (!home) throw new Error(`Offer ${offer.id} has units with nowhere to go back to`);
    return transferEntries(escrowAccountId, home, { [l.assetDefinitionId]: l.quantity });
  });
  await postTransaction(tx, {
    worldId,
    type: 'TRADE_RETURN',
    actorPlayerId: null,
    reference: { type: 'trade_offer', id: offer.id },
    description: `Trade offer ${status}: got back ${describeLines(ctx, lines)}`,
    gameTime: at,
    entries,
  });
  await markClosed(tx, offer, status, at, reason);

  const balances = await getBalances(tx, sellerAccountId);
  await publishToPlayer(tx, sellerPlayerId, 'player.assets.changed', { balances });
  for (const buildingId of new Set([...sources, ...(store ? [store.id] : [])])) {
    await publishToPlayer(tx, sellerPlayerId, 'player.building.changed', { buildingId });
  }
}

/**
 * The warehouse that the goods of an offer came from, if they can go back there.
 * If it is gone or has another owner, they go to the main inventory.
 */
async function goodsHome(
  tx: Transaction,
  { goodsFromBuildingId, sellerPlayerId }: TradeOfferRow,
): Promise<{ id: string; accountId: string } | undefined> {
  if (!goodsFromBuildingId) return undefined;
  const [store] = await tx
    .select({ id: buildings.id, accountId: buildings.inventoryAccountId })
    .from(buildings)
    .where(
      and(
        eq(buildings.id, goodsFromBuildingId),
        eq(buildings.ownerPlayerId, sellerPlayerId),
        ne(buildings.status, 'destroyed'),
      ),
    );
  return store;
}

/**
 * Voids every open offer that depends on a building: one that offers it or
 * asks for it, holds units from it, or delivers units to it.
 */
export async function voidOffersFor(
  ctx: GameContext,
  tx: Transaction,
  buildingId: string,
  reason: string,
  /** Game time, ms. */
  at: number,
): Promise<void> {
  const naming = tx
    .select({ id: tradeOfferLines.tradeOfferId })
    .from(tradeOfferLines)
    .where(eq(tradeOfferLines.buildingId, buildingId));
  const open = await tx
    .select()
    .from(tradeOffers)
    .where(
      and(
        eq(tradeOffers.status, 'open'),
        or(eq(tradeOffers.receiveAtBuildingId, buildingId), inArray(tradeOffers.id, naming)),
      ),
    )
    .orderBy(tradeOffers.id);
  for (const offer of open) {
    await returnOffer(ctx, tx, offer, 'void', at, reason);
    for (const playerId of [offer.sellerPlayerId, offer.recipientPlayerId]) {
      if (!playerId) continue;
      await publishToPlayer(tx, playerId, 'player.notification', {
        message: `A trade offer is void. ${reason}`,
      });
    }
  }
}

/** Whether an open offer holds units taken out of this building. */
export async function hasUnitsInEscrow(
  ctx: GameContext,
  tx: Transaction,
  buildingId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ assetId: tradeOfferLines.assetDefinitionId })
    .from(tradeOfferLines)
    .innerJoin(tradeOffers, eq(tradeOffers.id, tradeOfferLines.tradeOfferId))
    .where(
      and(
        eq(tradeOffers.status, 'open'),
        eq(tradeOfferLines.side, 'offer'),
        eq(tradeOfferLines.buildingId, buildingId),
      ),
    );
  return rows.some((r) => ctx.definitions.units.has(r.assetId));
}
