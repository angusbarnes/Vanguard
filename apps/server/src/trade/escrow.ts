import { and, eq } from 'drizzle-orm';
import {
  tradeOfferLines,
  tradeOffers,
  tradeOrders,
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
import { byId } from '../buildings/records';
import type { GameContext } from '../context';
import { changeRow, deleteRow, memoryOf } from '../world/memory';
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

/** An offer, also one that is closed. */
export async function lockOffer(
  tx: Transaction,
  worldId: string,
  offerId: string,
): Promise<TradeOfferRow | undefined> {
  const open = memoryOf(tx).offers.get(offerId);
  if (open) return open.worldId === worldId ? open : undefined;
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
  changeRow(tx, tradeOffers, offer.id, { status, closedAt: new Date(at), closedReason: reason });
  await announceTrade(tx, offer);
  const order = offer.postOrderId ? memoryOf(tx).tradeOrders.get(offer.postOrderId) : undefined;
  if (!order) return;
  // An order that is posted once has had its turn.
  if (order.repeatHours === null) deleteRow(tx, tradeOrders, order.id);
  await publishToPlayer(tx, order.ownerPlayerId, 'player.tradeOrders.changed', {});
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
  const places = memoryOf(tx).buildings;
  const inventories = new Map(sources.map((id) => [id, places.get(id)?.inventoryAccountId]));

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
  const store = memoryOf(tx).buildings.get(goodsFromBuildingId);
  if (store?.ownerPlayerId !== sellerPlayerId || store.status === 'destroyed') return undefined;
  return { id: store.id, accountId: store.inventoryAccountId };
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
  const naming = await linesAbout(tx, buildingId);
  const open = memoryOf(tx)
    .offers.all()
    .filter((o) => o.receiveAtBuildingId === buildingId || naming.some((l) => l.offerId === o.id))
    .sort(byId);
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

/** What offers, open or closed, say about a building. */
const linesAbout = (tx: Transaction, buildingId: string) =>
  tx
    .select({
      offerId: tradeOfferLines.tradeOfferId,
      side: tradeOfferLines.side,
      assetId: tradeOfferLines.assetDefinitionId,
    })
    .from(tradeOfferLines)
    .where(eq(tradeOfferLines.buildingId, buildingId));

/** Whether an open offer holds units taken out of this building. */
export async function hasUnitsInEscrow(
  ctx: GameContext,
  tx: Transaction,
  buildingId: string,
): Promise<boolean> {
  const { offers } = memoryOf(tx);
  const rows = (await linesAbout(tx, buildingId)).filter(
    (l) => l.side === 'offer' && offers.get(l.offerId),
  );
  return rows.some((r) => ctx.definitions.units.has(r.assetId));
}
