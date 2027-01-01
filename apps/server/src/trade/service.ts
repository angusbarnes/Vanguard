import { and, count, eq, inArray } from 'drizzle-orm';
import {
  armies,
  assetInstances,
  buildings,
  tradeOfferLines,
  tradeOffers,
  type Transaction,
  type TradeOfferLineRow,
  type TradeOfferRow,
  type WorldRow,
} from '@vanguard/db';
import {
  checkTradeTerms,
  countOf,
  isWarehouse,
  HOUR_MS,
  instanceTransferEntries,
  isMoney,
  sendToBuilding,
  spreadMoney,
  standingAt,
  TradeRuleError,
  transferEntries,
  transferRefusal,
  unitTotal,
  type JournalEntry,
  type TradeSide,
} from '@vanguard/game-engine';
import type {
  AssetBalances,
  Cargo,
  Trade,
  UnitSource,
  acceptTradeRequestSchema,
  createTradeRequestSchema,
} from '@vanguard/shared';
import type { z } from 'zod';
import { AppError } from '../api/errors';
import { insertArmyRow } from '../armies/units';
import { legColumns } from '../armies/records';
import { createEscrowAccount, findPlayerAccountId, getBalances } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import {
  deposit,
  holdsMoney,
  loadVaults,
  payingVaults,
  payOut,
  preferring,
} from '../bank/accounts';
import { toArmyState, type Military } from '../battles/military';
import { runInWorld } from '../world/commands';
import { buildingName } from '../buildings/construction';
import { settleBuildings } from '../buildings/jobs';
import { changeOwner, closeAccounts } from '../buildings/ownership';
import { loadBuildings, statusAt, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { accountOf, loadStores } from '../logistics/convoys';
import { loadFreeSpace } from '../logistics/space';
import { requireSpace } from '../logistics/stock';
import { publishToPlayer } from '../realtime/publish';
import type { DueEvent } from '../scheduler/handlers';
import { scheduleEvent } from '../scheduler/events';
import { requireGarrison } from '../armies/orders';
import { deliverGoods } from './delivery';
import {
  announceTrade,
  describeLines,
  hasUnitsInEscrow,
  loadLines,
  lockOffer,
  markClosed,
  returnOffer,
} from './escrow';
import { playersWithTradingPost, toTrades } from './views';

/**
 * Trade between players (spec 10): offers to one of them, and open listings that
 * the first to accept gets. Every command runs under the
 * world lock in one database transaction, so what is offered can never be
 * spent twice and an offer can never be accepted twice.
 */

type CreateTrade = z.output<typeof createTradeRequestSchema>;
type AcceptTrade = z.output<typeof acceptTradeRequestSchema>;
type NewLine = Omit<typeof tradeOfferLines.$inferInsert, 'tradeOfferId'>;

const POST_NEEDED = 'You need a finished, undamaged trading post.';

const notFound = () => new AppError(404, 'TRADE_NOT_FOUND', 'There is no such offer.');

export async function createTrade(
  ctx: GameContext,
  world: WorldRow,
  sellerId: string,
  request: CreateTrade,
): Promise<Trade> {
  const { offer, request: wanted, toPlayerId } = request;
  const limits = ctx.definitions.config.trade;
  const hours = request.hours ?? limits.defaultHours;
  if (hours > limits.maxHours) {
    throw new AppError(400, 'TOO_LONG', `An offer can stay open ${limits.maxHours} hours.`);
  }
  if (toPlayerId === sellerId) {
    throw new AppError(400, 'OWN_OFFER', 'Choose another player.');
  }
  const offeredUnits = mergeSources(offer.units);
  checkTerms(
    ctx,
    {
      goods: offer.goods,
      units: totalUnits(offeredUnits),
      buildings: offer.buildingIds,
      trophies: offer.trophyIds,
    },
    { goods: wanted.goods, units: wanted.units, buildings: wanted.buildingIds, trophies: [] },
    !toPlayerId,
  );
  if (offer.buildingIds.some((id) => offeredUnits.has(id))) {
    throw new AppError(
      409,
      'BUILDING_AND_ITS_UNITS',
      'Whatever is inside a building goes with it. Do not list its units as well.',
    );
  }

  return runInWorld(ctx, world.id, async (tx, now, military) => {
    const [open] = await tx
      .select({ n: count() })
      .from(tradeOffers)
      .where(and(eq(tradeOffers.sellerPlayerId, sellerId), eq(tradeOffers.status, 'open')));
    if ((open?.n ?? 0) >= limits.maxOpenOffers) {
      throw new AppError(
        409,
        'TOO_MANY_OFFERS',
        `You can have ${limits.maxOpenOffers} offers open at once.`,
      );
    }
    if (!(await playersWithTradingPost(ctx, tx, world.id, [sellerId])).has(sellerId)) {
      throw new AppError(409, 'NO_TRADING_POST', POST_NEEDED);
    }
    const sellerAccountId = await findPlayerAccountId(tx, world.id, sellerId);
    if (
      !sellerAccountId ||
      (toPlayerId && !(await findPlayerAccountId(tx, world.id, toPlayerId)))
    ) {
      throw new AppError(404, 'PLAYER_NOT_FOUND', 'There is no such player.');
    }
    const goodsFrom = await chosenStore(ctx, tx, world.id, sellerId, now, request.goodsFrom);
    const goodsTo = await chosenStore(ctx, tx, world.id, sellerId, now, request.goodsTo);
    if (goodsTo && offer.buildingIds.includes(goodsTo.record.id)) {
      throw new AppError(409, 'NO_DESTINATION', 'Choose a store that you are not giving away.');
    }
    if (goodsTo) {
      const goods = withoutMoney(ctx, wanted.goods);
      await requireRoom(ctx, tx, goodsTo.record, { goods, trophyIds: [] });
    }
    const goodsAccountId = goodsFrom?.accountId ?? sellerAccountId;
    const { currency } = ctx.definitions.config.money;
    const usesMoney = !!(offer.goods[currency] ?? wanted.goods[currency]);
    const vaults = await loadVaults(ctx.definitions, tx, world.id, sellerId, now);
    // If several accounts pay, the coins come back into the one that gave the most.
    const moneyAccount = offer.goods[currency] ? payingVaults(vaults)[0] : vaults[0];

    const escrowAccountId = await createEscrowAccount(tx, world.id);
    const entries: JournalEntry[] = [];
    const lines: NewLine[] = [];

    for (const [assetId, quantity] of Object.entries(offer.goods)) {
      entries.push(
        ...(assetId === currency
          ? payOut(ctx.definitions, vaults, quantity, escrowAccountId)
          : transferEntries(goodsAccountId, escrowAccountId, { [assetId]: quantity })),
      );
      lines.push({ side: 'offer', assetDefinitionId: assetId, quantity });
    }

    const sources = await ownBuildings(ctx, tx, world.id, sellerId, [...offeredUnits.keys()], now);
    for (const source of sources) {
      const units = offeredUnits.get(source.id) ?? {};
      requireHolds(ctx, source, await getBalances(tx, source.inventoryAccountId), units);
      entries.push(...transferEntries(source.inventoryAccountId, escrowAccountId, units));
      for (const [assetId, quantity] of Object.entries(units)) {
        lines.push({ side: 'offer', assetDefinitionId: assetId, quantity, buildingId: source.id });
      }
    }

    const given = await ownBuildings(ctx, tx, world.id, sellerId, offer.buildingIds, now);
    for (const building of given) {
      await requireTransferable(ctx, tx, military, building, now);
      if ((await instanceHolder(tx, building.assetInstanceId)) !== sellerAccountId) {
        throw new AppError(409, 'ALREADY_OFFERED', 'That building is part of another offer.');
      }
      entries.push(
        ...instanceTransferEntries(
          sellerAccountId,
          escrowAccountId,
          building.buildingType,
          building.assetInstanceId,
        ),
      );
      lines.push({
        side: 'offer',
        assetDefinitionId: building.buildingType,
        quantity: 1,
        assetInstanceId: building.assetInstanceId,
        buildingId: building.id,
      });
    }

    for (const trophyId of offer.trophyIds) {
      const [trophy] = await tx
        .select()
        .from(assetInstances)
        .where(eq(assetInstances.id, trophyId));
      if (
        trophy?.accountId !== goodsAccountId ||
        trophy.status !== 'active' ||
        !ctx.definitions.trophies.has(trophy.assetDefinitionId)
      ) {
        throw new AppError(404, 'TROPHY_NOT_FOUND', 'You have no such trophy there.');
      }
      entries.push(
        ...instanceTransferEntries(
          goodsAccountId,
          escrowAccountId,
          trophy.assetDefinitionId,
          trophy.id,
        ),
      );
      lines.push({
        side: 'offer',
        assetDefinitionId: trophy.assetDefinitionId,
        quantity: 1,
        assetInstanceId: trophy.id,
      });
    }

    for (const [assetId, quantity] of Object.entries({ ...wanted.goods, ...wanted.units })) {
      lines.push({ side: 'request', assetDefinitionId: assetId, quantity });
    }
    for (const id of wanted.buildingIds) {
      const building = military.state.buildings.get(id);
      if (building?.ownerId !== toPlayerId) {
        throw new AppError(404, 'BUILDING_NOT_FOUND', 'They have no such building.');
      }
      const [record] = await loadBuildings(tx, eq(buildings.id, id));
      if (!record) throw new AppError(404, 'BUILDING_NOT_FOUND', 'They have no such building.');
      lines.push({
        side: 'request',
        assetDefinitionId: record.buildingType,
        quantity: 1,
        assetInstanceId: record.assetInstanceId,
        buildingId: record.id,
      });
    }

    let receiveAtBuildingId: string | null = null;
    if (unitTotal(wanted.units) > 0) {
      const garrison = ownGarrison(ctx, military, sellerId, request.receiveAt);
      if (offer.buildingIds.includes(garrison)) {
        throw new AppError(
          409,
          'NO_DESTINATION',
          'Choose a garrison that you are not giving away.',
        );
      }
      receiveAtBuildingId = garrison;
    }

    // An agreement between players, so on the real clock (spec 5.6).
    const expiresAt = ctx.wallClock.now().getTime() + hours * HOUR_MS;
    const [created] = await tx
      .insert(tradeOffers)
      .values({
        worldId: world.id,
        sellerPlayerId: sellerId,
        recipientPlayerId: toPlayerId ?? null,
        escrowAccountId,
        receiveAtBuildingId,
        goodsFromBuildingId: goodsFrom?.record.id ?? null,
        goodsToBuildingId: goodsTo?.record.id ?? null,
        moneyAccountId: usesMoney ? (moneyAccount?.accountId ?? null) : null,
        createdAt: new Date(now),
        expiresAt: new Date(expiresAt),
      })
      .returning();
    if (!created) throw new Error('Trade offer insert returned no row');
    await tx.insert(tradeOfferLines).values(lines.map((l) => ({ ...l, tradeOfferId: created.id })));
    await postTransaction(tx, {
      worldId: world.id,
      type: 'TRADE_OFFER',
      actorPlayerId: sellerId,
      reference: { type: 'trade_offer', id: created.id },
      description: `Put up for trade: ${describeLines(
        ctx,
        (await loadLines(tx, created.id)).filter((l) => l.side === 'offer'),
      )}`,
      gameTime: now,
      entries,
    });
    await scheduleEvent(tx, {
      worldId: world.id,
      type: 'TRADE_EXPIRY',
      entityType: 'trade_offer',
      entityId: created.id,
      due: { realTime: expiresAt },
    });

    const [trade] = await toTrades(ctx, tx, world.id, [created]);
    if (!trade) throw new Error('New trade offer could not be read back');
    await announceAssets(tx, sellerId, sellerAccountId);
    for (const source of sources) await announceBuilding(tx, sellerId, source.id);
    if (goodsFrom) await announceBuilding(tx, sellerId, goodsFrom.record.id);
    await announceTrade(tx, created);
    if (toPlayerId) {
      await publishToPlayer(tx, toPlayerId, 'player.notification', {
        message: `${trade.seller.name} has sent you a trade offer.`,
      });
    }
    return trade;
  });
}

export async function acceptTrade(
  ctx: GameContext,
  world: WorldRow,
  buyerId: string,
  offerId: string,
  request: AcceptTrade,
): Promise<Trade> {
  const unitsFrom = mergeSources(request.unitsFrom);
  return runInWorld(ctx, world.id, async (tx, now, military) => {
    const offer = await lockOffer(tx, world.id, offerId);
    if (!offer || (offer.recipientPlayerId ?? buyerId) !== buyerId) throw notFound();
    if (offer.sellerPlayerId === buyerId) {
      throw new AppError(409, 'OWN_OFFER', 'This is your own listing.');
    }
    requireOpen(offer);
    if (offer.expiresAt.getTime() <= ctx.wallClock.now().getTime()) {
      throw new AppError(409, 'TRADE_EXPIRED', 'This offer has expired.');
    }
    const sellerId = offer.sellerPlayerId;
    const posts = await playersWithTradingPost(ctx, tx, world.id, [buyerId, sellerId]);
    if (!posts.has(buyerId)) throw new AppError(409, 'NO_TRADING_POST', POST_NEEDED);
    if (!posts.has(sellerId)) {
      throw new AppError(
        409,
        'NO_TRADING_POST',
        'Their trading post is not working at the moment.',
      );
    }
    const sellerAccountId = await findPlayerAccountId(tx, world.id, sellerId);
    const buyerAccountId = await findPlayerAccountId(tx, world.id, buyerId);
    if (!sellerAccountId || !buyerAccountId) throw new Error(`Offer ${offer.id} lacks accounts`);

    const lines = await loadLines(tx, offer.id);
    const offered = lines.filter((l) => l.side === 'offer');
    const requested = lines.filter((l) => l.side === 'request');
    const isUnit = (l: TradeOfferLineRow) => ctx.definitions.units.has(l.assetDefinitionId);
    const isBuilding = (l: TradeOfferLineRow) => ctx.definitions.buildings.has(l.assetDefinitionId);
    const requestedUnits = Object.fromEntries(
      requested.filter(isUnit).map((l) => [l.assetDefinitionId, l.quantity]),
    );
    requireSameUnits(requestedUnits, totalUnits(unitsFrom));

    // The buildings that change hands, both ways.
    const takenBack = await ownBuildings(
      ctx,
      tx,
      world.id,
      buyerId,
      requested.filter(isBuilding).map((l) => l.buildingId!),
      now,
    );
    const given = await ownBuildings(
      ctx,
      tx,
      world.id,
      sellerId,
      offered.filter(isBuilding).map((l) => l.buildingId!),
      now,
    );
    const leaving = new Set([...given, ...takenBack].map((b) => b.id));
    const goodsFrom = await chosenStore(ctx, tx, world.id, buyerId, now, request.goodsFrom);
    const goodsTo = await chosenStore(ctx, tx, world.id, buyerId, now, request.goodsTo);
    if (goodsTo && leaving.has(goodsTo.record.id)) {
      throw new AppError(409, 'NO_DESTINATION', 'Choose a store that you keep.');
    }
    const buyerGoodsId = goodsFrom?.accountId ?? buyerAccountId;
    const handOvers: { building: BuildingRecord; to: string }[] = [];
    for (const [list, to] of [
      [given, buyerId],
      [takenBack, sellerId],
    ] as const) {
      for (const building of list) {
        await requireTransferable(ctx, tx, military, building, now);
        handOvers.push({ building: await closeAccounts(ctx, tx, building, now), to });
      }
    }

    const entries: JournalEntry[] = [];
    // What the buyer pays.
    for (const l of requested) {
      if (isBuilding(l)) {
        if ((await instanceHolder(tx, l.assetInstanceId!)) !== buyerAccountId) {
          throw new AppError(409, 'ALREADY_OFFERED', 'That building is part of an offer of yours.');
        }
        entries.push(
          ...instanceTransferEntries(
            buyerAccountId,
            sellerAccountId,
            l.assetDefinitionId,
            l.assetInstanceId!,
          ),
        );
      }
    }
    // What the buyer gets, apart from units.
    for (const l of offered) {
      if (!isBuilding(l)) continue;
      entries.push(
        ...instanceTransferEntries(
          offer.escrowAccountId,
          buyerAccountId,
          l.assetDefinitionId,
          l.assetInstanceId!,
        ),
      );
    }
    // Goods and trophies travel by convoy, both ways.
    const isCoins = (l: TradeOfferLineRow) => isMoney(ctx.definitions, l.assetDefinitionId);
    const isGood = (l: TradeOfferLineRow) => !isUnit(l) && !l.assetInstanceId && !isCoins(l);
    const goodsOf = (list: readonly TradeOfferLineRow[]) =>
      Object.fromEntries(list.filter(isGood).map((l) => [l.assetDefinitionId, l.quantity]));
    const bought = {
      goods: goodsOf(offered),
      trophies: offered
        .filter((l) => l.assetInstanceId && !isBuilding(l))
        .map((l) => ({ id: l.assetInstanceId!, assetId: l.assetDefinitionId })),
    };
    const paid = { goods: goodsOf(requested), trophies: [] };
    if (goodsTo) {
      await requireRoom(ctx, tx, goodsTo.record, {
        goods: bought.goods,
        trophyIds: bought.trophies.map((t) => t.id),
      });
    }
    await requirePartnerRoom(ctx, tx, offer, paid.goods);
    entries.push(
      ...(await exchangeMoney(ctx, tx, offer, buyerId, now, {
        offered: quantityOf(offered.filter(isCoins)),
        requested: quantityOf(requested.filter(isCoins)),
      })),
    );
    entries.push(
      ...(await deliverGoods(ctx, tx, military, {
        ...bought,
        offerId: offer.id,
        giver: sellerId,
        receiver: buyerId,
        fromAccountId: offer.escrowAccountId,
        fromBuildingId: offer.goodsFromBuildingId,
        toBuildingId: goodsTo?.record.id ?? null,
        leaving,
      })),
      ...(await deliverGoods(ctx, tx, military, {
        ...paid,
        offerId: offer.id,
        giver: buyerId,
        receiver: sellerId,
        fromAccountId: buyerGoodsId,
        fromBuildingId: goodsFrom?.record.id ?? null,
        toBuildingId: offer.goodsToBuildingId,
        leaving,
      })),
    );

    // Units march from where they are to the garrison of their new owner.
    const deliveries: Delivery[] = [];
    const offeredUnits = offered.filter(isUnit);
    if (offeredUnits.length > 0) {
      const to = ownGarrison(ctx, military, buyerId, request.receiveAt);
      if (takenBack.some((b) => b.id === to)) {
        throw new AppError(409, 'NO_DESTINATION', 'Choose a garrison that you keep.');
      }
      for (const sourceId of new Set(offeredUnits.map((l) => l.buildingId!))) {
        deliveries.push({
          owner: buyerId,
          partner: sellerId,
          fromBuildingId: sourceId,
          fromAccountId: offer.escrowAccountId,
          toBuildingId: to,
          units: Object.fromEntries(
            offeredUnits
              .filter((l) => l.buildingId === sourceId)
              .map((l) => [l.assetDefinitionId, l.quantity]),
          ),
        });
      }
    }
    if (unitTotal(requestedUnits) > 0) {
      const to = ownGarrison(ctx, military, sellerId, offer.receiveAtBuildingId ?? undefined);
      const sources = await ownBuildings(ctx, tx, world.id, buyerId, [...unitsFrom.keys()], now);
      for (const source of sources) {
        const units = unitsFrom.get(source.id)!;
        requireHolds(ctx, source, await getBalances(tx, source.inventoryAccountId), units);
        deliveries.push({
          owner: sellerId,
          partner: buyerId,
          fromBuildingId: source.id,
          fromAccountId: source.inventoryAccountId,
          toBuildingId: to,
          units,
        });
      }
    }
    for (const delivery of deliveries) {
      entries.push(...(await formDelivery(ctx, tx, military, delivery)));
    }

    await postTransaction(tx, {
      worldId: world.id,
      type: 'TRADE_ACCEPT',
      actorPlayerId: buyerId,
      reference: { type: 'trade_offer', id: offer.id },
      description: `Traded ${describeLines(ctx, offered)} for ${describeLines(ctx, requested)}`,
      gameTime: now,
      entries,
    });
    if (offer.recipientPlayerId === null) {
      await tx
        .update(tradeOffers)
        .set({ recipientPlayerId: buyerId })
        .where(eq(tradeOffers.id, offer.id));
    }
    await markClosed(tx, offer, 'accepted', now);
    for (const { building, to } of handOvers) await changeOwner(ctx, tx, building, to, now);

    await announceAssets(tx, sellerId, sellerAccountId);
    await announceAssets(tx, buyerId, buyerAccountId);
    for (const d of deliveries) await announceBuilding(tx, d.partner, d.fromBuildingId);
    if (goodsFrom) await announceBuilding(tx, buyerId, goodsFrom.record.id);
    const [trade] = await toTrades(ctx, tx, world.id, [
      { ...offer, recipientPlayerId: buyerId, status: 'accepted', closedAt: new Date(now) },
    ]);
    if (!trade) throw new Error('Accepted trade could not be read back');
    await publishToPlayer(tx, sellerId, 'player.notification', {
      message: `${trade.recipient?.name} accepted your trade offer.`,
    });
    return trade;
  });
}

/** The seller takes an offer back, or the recipient turns it down. */
export async function closeTrade(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  offerId: string,
  how: 'cancelled' | 'declined',
): Promise<Trade> {
  return runInWorld(ctx, world.id, async (tx, now) => {
    const offer = await lockOffer(tx, world.id, offerId);
    const who = how === 'cancelled' ? offer?.sellerPlayerId : offer?.recipientPlayerId;
    if (!offer || who !== playerId) throw notFound();
    requireOpen(offer);
    await returnOffer(ctx, tx, offer, how, now);
    const [trade] = await toTrades(ctx, tx, world.id, [
      { ...offer, status: how, closedAt: new Date(now) },
    ]);
    if (!trade) throw new Error('Closed trade could not be read back');
    if (how === 'declined') {
      await publishToPlayer(tx, offer.sellerPlayerId, 'player.notification', {
        message: `${trade.recipient?.name} declined your trade offer.`,
      });
    }
    return trade;
  });
}

/** Handler for TRADE_EXPIRY. */
export async function expireTrade(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const offer = await lockOffer(tx, event.worldId, event.entityId);
  if (!offer || offer.status !== 'open' || event.dueRealTime === null) return;
  if (offer.expiresAt.getTime() > event.dueRealTime) return;
  await returnOffer(ctx, tx, offer, 'expired', event.dueGameTime);
  await publishToPlayer(tx, offer.sellerPlayerId, 'player.notification', {
    message: 'A trade offer of yours expired. You have everything back.',
  });
}

function requireOpen(offer: TradeOfferRow): void {
  if (offer.status !== 'open') {
    throw new AppError(409, 'TRADE_CLOSED', `This offer is ${offer.status} already.`);
  }
}

function checkTerms(
  ctx: GameContext,
  offered: TradeSide,
  requested: TradeSide,
  open: boolean,
): void {
  try {
    checkTradeTerms(ctx.definitions, offered, requested, open);
  } catch (error) {
    if (error instanceof TradeRuleError) throw new AppError(400, error.code, error.message);
    throw error;
  }
}

/** Units per source building, with repeated buildings added up. */
function mergeSources(sources: readonly UnitSource[]): Map<string, Record<string, number>> {
  const merged = new Map<string, Record<string, number>>();
  for (const { buildingId, units } of sources) {
    if (Object.keys(units).length === 0) continue;
    const total = merged.get(buildingId) ?? {};
    for (const [id, n] of Object.entries(units)) total[id] = (total[id] ?? 0) + n;
    merged.set(buildingId, total);
  }
  return merged;
}

function totalUnits(sources: Map<string, Record<string, number>>): Record<string, number> {
  const total: Record<string, number> = {};
  for (const units of sources.values()) {
    for (const [id, n] of Object.entries(units)) total[id] = (total[id] ?? 0) + n;
  }
  return total;
}

function requireSameUnits(asked: AssetBalances, chosen: AssetBalances): void {
  const ids = new Set([...Object.keys(asked), ...Object.keys(chosen)]);
  if ([...ids].some((id) => (asked[id] ?? 0) !== (chosen[id] ?? 0))) {
    throw new AppError(409, 'WRONG_UNITS', 'Choose exactly the units that are asked for.');
  }
}

/** Buildings of a player, locked, with whatever is due in them done. */
async function ownBuildings(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  playerId: string,
  ids: readonly string[],
  now: number,
): Promise<BuildingRecord[]> {
  if (ids.length === 0) return [];
  const found = await loadBuildings(
    tx,
    and(
      eq(buildings.worldId, worldId),
      eq(buildings.ownerPlayerId, playerId),
      inArray(buildings.id, [...ids]),
    ),
    { lock: true },
  );
  if (found.length !== new Set(ids).size) {
    throw new AppError(404, 'BUILDING_NOT_FOUND', 'One of the buildings is no longer there.');
  }
  // Soldiers whose training is due can be traded at once.
  return settleBuildings(ctx, tx, found, now);
}

function requireHolds(
  ctx: GameContext,
  building: BuildingRecord,
  inventory: AssetBalances,
  units: AssetBalances,
): void {
  for (const [id, n] of Object.entries(units)) {
    if ((inventory[id] ?? 0) < n) {
      throw new AppError(
        409,
        'INSUFFICIENT_UNITS',
        `The ${buildingName(ctx, building).toLowerCase()} at (${building.tileX}, ${building.tileY}) does not hold that many.`,
      );
    }
  }
}

interface Store {
  record: BuildingRecord;
  accountId: string;
}

/** The store that a player has chosen, locked; undefined for the main inventory. */
async function chosenStore(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  playerId: string,
  now: number,
  buildingId: string | undefined,
): Promise<Store | undefined> {
  if (!buildingId) return undefined;
  const [record] = await loadStores(ctx, tx, worldId, playerId, now, [buildingId]);
  return record && { record, accountId: await accountOf(ctx, tx, record) };
}

const quantityOf = (lines: readonly TradeOfferLineRow[]): number =>
  lines.reduce((sum, l) => sum + l.quantity, 0);

const withoutMoney = (ctx: GameContext, goods: AssetBalances): AssetBalances =>
  Object.fromEntries(Object.entries(goods).filter(([id]) => !isMoney(ctx.definitions, id)));

/** Money changes hands at once, unlike goods: it goes from account to account (spec 10.5). */
async function exchangeMoney(
  ctx: GameContext,
  tx: Transaction,
  offer: TradeOfferRow,
  buyerId: string,
  /** Game time, ms. */
  now: number,
  { offered, requested }: { offered: number; requested: number },
): Promise<JournalEntry[]> {
  if (offered + requested === 0) return [];
  const { definitions } = ctx;
  const buyer = await loadVaults(definitions, tx, offer.worldId, buyerId, now);
  const entries: JournalEntry[] = [];
  if (requested > 0) {
    const seller = await loadVaults(definitions, tx, offer.worldId, offer.sellerPlayerId, now);
    if (spreadMoney(requested, seller).left > 0) {
      throw new AppError(
        409,
        'PARTNER_ACCOUNTS_FULL',
        'Their accounts have no room for the money at the moment.',
      );
    }
    // Through the escrow, so that the ledger shows both halves of the exchange.
    const accounts = preferring(seller, offer.moneyAccountId);
    entries.push(
      ...payOut(definitions, buyer, requested, offer.escrowAccountId),
      ...deposit(definitions, accounts, requested, offer.escrowAccountId, 'refuse'),
    );
  }
  if (offered > 0) {
    entries.push(...deposit(definitions, buyer, offered, offer.escrowAccountId, 'refuse'));
  }
  return entries;
}

/** Refuses goods that do not fit into the store. The main inventory has no limit. */
async function requireRoom(
  ctx: GameContext,
  tx: Transaction,
  store: BuildingRecord,
  cargo: Cargo,
): Promise<void> {
  if (isWarehouse(ctx.definitions, store.buildingType)) await requireSpace(ctx, tx, store, cargo);
}

/** Refuses a payment that the seller's warehouse has no room for any more. */
async function requirePartnerRoom(
  ctx: GameContext,
  tx: Transaction,
  offer: TradeOfferRow,
  goods: AssetBalances,
): Promise<void> {
  if (!offer.goodsToBuildingId) return;
  const [store] = await loadBuildings(
    tx,
    and(
      eq(buildings.id, offer.goodsToBuildingId),
      eq(buildings.ownerPlayerId, offer.sellerPlayerId),
    ),
  );
  if (!store || !isWarehouse(ctx.definitions, store.buildingType)) return;
  const free = (await loadFreeSpace(ctx.definitions, tx, [store])).get(store.id) ?? 0;
  if (countOf(goods) > free) {
    throw new AppError(
      409,
      'PARTNER_WAREHOUSE_FULL',
      'Their warehouse has no room for the payment at the moment.',
    );
  }
}

/** Refuses to move a building that is busy. */
async function requireTransferable(
  ctx: GameContext,
  tx: Transaction,
  { state }: Military,
  building: BuildingRecord,
  now: number,
): Promise<void> {
  const underAttack = [...state.armies.values()].some(
    (army) =>
      (army.target?.order === 'attack' && army.target.buildingId === building.id) ||
      (army.bombard?.kind === 'building' && army.bombard.id === building.id),
  );
  const refusal = transferRefusal({
    finished: statusAt(building, now) === 'active',
    repairing: building.repairCompletesAt !== null,
    underAttack,
    unitsInEscrow: await hasUnitsInEscrow(ctx, tx, building.id),
    holdsMoney: await holdsMoney(ctx.definitions, tx, building.id),
  });
  if (refusal) {
    const name = `${buildingName(ctx, building)} at (${building.tileX}, ${building.tileY})`;
    throw new AppError(409, refusal.code, `${name} cannot change hands: ${refusal.message}`);
  }
}

async function instanceHolder(tx: Transaction, instanceId: string): Promise<string | undefined> {
  const [row] = await tx
    .select({ accountId: assetInstances.accountId })
    .from(assetInstances)
    .where(eq(assetInstances.id, instanceId));
  return row?.accountId;
}

/** A finished garrison of the player, to which units can march. */
function ownGarrison(
  ctx: GameContext,
  { state, now }: Military,
  playerId: string,
  buildingId: string | undefined,
): string {
  const building = buildingId ? state.buildings.get(buildingId) : undefined;
  if (building?.ownerId !== playerId) {
    throw new AppError(409, 'NO_DESTINATION', 'A garrison for the units to march to is needed.');
  }
  requireGarrison(ctx, building, now);
  return building.id;
}

interface Delivery {
  owner: string;
  /** Who gives the units away. */
  partner: string;
  fromBuildingId: string;
  /** The escrow account, or the inventory of the building. */
  fromAccountId: string;
  toBuildingId: string;
  units: Record<string, number>;
}

/**
 * Turns units that change owner into an army of the new one, on its way from
 * the building they are in to their new garrison. The other party of the trade
 * leaves it alone on the way, or the two sides of an exchange would fight where
 * their columns cross; everyone else may attack it. Returns the ledger entries
 * that move the units.
 */
async function formDelivery(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  { owner, partner, fromBuildingId, fromAccountId, toBuildingId, units }: Delivery,
): Promise<JournalEntry[]> {
  const { state, simulation, worldId, now } = military;
  const { maxPerPlayer } = ctx.definitions.config.army;
  const [held] = await tx
    .select({ n: count() })
    .from(armies)
    .where(
      and(
        eq(armies.worldId, worldId),
        eq(armies.ownerPlayerId, owner),
        eq(armies.status, 'active'),
      ),
    );
  // Armies formed earlier by this same trade count already.
  if ((held?.n ?? 0) >= maxPerPlayer) {
    throw new AppError(
      409,
      'ARMY_LIMIT_REACHED',
      'The units cannot march: their new owner has as many armies as is possible.',
    );
  }
  const source = state.buildings.get(fromBuildingId);
  if (!source) throw new Error(`Building ${fromBuildingId} is not standing`);

  const record = await insertArmyRow(tx, military, unitTotal(units), {
    ownerPlayerId: owner,
    ...legColumns(standingAt(source.position, now)),
  });
  const army = toArmyState({
    army: record,
    units: { ...units },
    supplies: { ammunition: 0, fuel: 0, shells: 0 },
  });
  state.armies.set(army.id, army);
  state.changedArmies.add(army.id);
  sendToBuilding(simulation, state, army, { buildingId: toBuildingId, order: 'station' }, now);
  army.safeConduct = partner;
  return transferEntries(fromAccountId, record.inventoryAccountId, units);
}

const announceAssets = async (tx: Transaction, playerId: string, accountId: string) =>
  publishToPlayer(tx, playerId, 'player.assets.changed', {
    balances: await getBalances(tx, accountId),
  });

const announceBuilding = (tx: Transaction, playerId: string, buildingId: string) =>
  publishToPlayer(tx, playerId, 'player.building.changed', { buildingId });
