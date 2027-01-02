import {
  tradeOfferLines,
  tradeOffers,
  tradeOrders,
  type DbExecutor,
  type TradeOrderRow,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import {
  assetName,
  commoditiesOf,
  countOf,
  HOUR_MS,
  isOrderable,
  spreadMoney,
  transferEntries,
  type JournalEntry,
} from '@vanguard/game-engine';
import type { CreateTradeOrderRequest, TradeOrder } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { createEscrowAccount, findPlayerAccountId, getBalances } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { deposit, loadVaults, payingVaults, payOut, preferring } from '../bank/accounts';
import { playersWithWorking } from '../buildings/abilities';
import { buildingName } from '../buildings/construction';
import { byId, loadBuildings, statusAt, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { suppliesFor } from '../logistics/sources';
import { quoteTrade, settlePrice, taxEntries, taxNote } from '../market/service';
import { publishToPlayer } from '../realtime/publish';
import type { DueEvent } from '../scheduler/handlers';
import { runInWorld } from '../world/commands';
import { addRow, changeRow, deleteRow, memoryOf, saveChanges } from '../world/memory';
import { readWorld } from '../world/queue';
import { announceTrade, markClosed, returnOffer } from './escrow';

/**
 * The standing orders of trading posts (spec 10.7). An order posts a public offer,
 * which any player can accept like another. What is bought arrives at the post as
 * if it had made it, and is taken to the store that it delivers to; what is sold
 * comes out of the store that it draws from. For a commodity the market fills the
 * offer once its price is as good as the one asked.
 */

const definitionOf = (ctx: GameContext, building: BuildingRecord) =>
  ctx.definitions.buildings.get(building.buildingType);

/** Finished and undamaged. */
const isWorking = (building: BuildingRecord, now: number) =>
  statusAt(building, now) === 'active' && building.damagedAt === null;

const openOfferOf = (db: DbExecutor, order: TradeOrderRow) =>
  memoryOf(db)
    .offers.by('world', order.worldId)
    .find((o) => o.postOrderId === order.id);

const announceOrders = (tx: Transaction, playerId: string) =>
  publishToPlayer(tx, playerId, 'player.tradeOrders.changed', {});

const toOrder = (db: DbExecutor, row: TradeOrderRow): TradeOrder => ({
  id: row.id,
  buildingId: row.buildingId,
  side: row.side,
  assetId: row.assetDefinitionId,
  quantity: row.quantity,
  price: row.price,
  repeatHours: row.repeatHours,
  nextPostAt: row.nextPostAt?.toISOString() ?? null,
  listed: !!openOfferOf(db, row),
  problem: row.problem,
});

export function listTradeOrders(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<TradeOrder[]> {
  return readWorld(ctx, async () =>
    memoryOf(ctx.db)
      .tradeOrders.by('owner', playerId)
      .filter((o) => o.worldId === world.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || byId(a, b))
      .map((o) => toOrder(ctx.db, o)),
  );
}

/** Adds an order to a trading post, and posts it at once if it can be. */
export async function createTradeOrder(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  request: CreateTradeOrderRequest,
): Promise<TradeOrder> {
  const { buildingId, side, assetId, quantity, price, repeatHours = null } = request;
  if (!isOrderable(ctx.definitions, assetId)) {
    throw new AppError(400, 'UNKNOWN_ASSET', 'Only goods can be ordered.');
  }
  return runInWorld(ctx, world.id, async (tx, now) => {
    const [building] = await loadBuildings(tx, { id: buildingId, ownerPlayerId: playerId });
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    const posted = definitionOf(ctx, building)?.tradeOrders;
    if (!posted) {
      throw new AppError(409, 'NO_TRADE_ORDERS', 'This building takes no trade orders.');
    }
    if (memoryOf(tx).tradeOrders.by('building', buildingId).length >= posted.max) {
      throw new AppError(409, 'TOO_MANY_ORDERS', `It can have ${posted.max} orders at once.`);
    }
    if (side === 'buy' && quantity > posted.capacity) {
      throw new AppError(
        409,
        'ORDER_TOO_LARGE',
        `It has room for ${posted.capacity.toLocaleString('en')} at a time.`,
      );
    }
    const realNow = ctx.wallClock.now().getTime();
    const order = addRow(tx, tradeOrders, {
      worldId: world.id,
      ownerPlayerId: playerId,
      buildingId,
      side,
      assetDefinitionId: assetId,
      quantity,
      price,
      repeatHours,
      nextPostAt: repeatHours === null ? null : new Date(realNow + repeatHours * HOUR_MS),
      createdAt: new Date(now),
    });
    const problem = await postOrder(ctx, tx, order, now, realNow);
    if (problem) {
      // One that is posted once and cannot be would be of no use.
      if (repeatHours === null) throw new AppError(409, 'ORDER_NOT_POSTED', problem);
      changeRow(tx, tradeOrders, order.id, { problem });
    }
    await announceOrders(tx, playerId);
    return toOrder(tx, memoryOf(tx).tradeOrders.get(order.id)!);
  });
}

/** Takes an order away, and its offer with it. */
export async function cancelTradeOrder(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  orderId: string,
): Promise<void> {
  await runInWorld(ctx, world.id, async (tx, now) => {
    const order = memoryOf(tx).tradeOrders.get(orderId);
    if (order?.ownerPlayerId !== playerId || order.worldId !== world.id) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'There is no such order.');
    }
    await closeOrder(ctx, tx, order, 'cancelled', now, null);
  });
}

async function closeOrder(
  ctx: GameContext,
  tx: Transaction,
  order: TradeOrderRow,
  how: 'cancelled' | 'void',
  /** Game time, ms. */
  now: number,
  reason: string | null,
): Promise<void> {
  const offer = openOfferOf(tx, order);
  if (offer) await returnOffer(ctx, tx, offer, how, now, reason);
  if (memoryOf(tx).tradeOrders.get(order.id)) deleteRow(tx, tradeOrders, order.id);
  await announceOrders(tx, order.ownerPlayerId);
}

/** Ends the orders of a building that its owner does not have any more. */
export async function endTradeOrders(
  ctx: GameContext,
  tx: Transaction,
  /** As it was before. */
  building: BuildingRecord,
  reason: string,
  /** Game time, ms. */
  now: number,
): Promise<void> {
  const orders = [...memoryOf(tx).tradeOrders.by('building', building.id)].sort(byId);
  if (orders.length === 0) return;
  for (const order of orders) await closeOrder(ctx, tx, order, 'void', now, reason);
  const ended = orders.length === 1 ? '1 trade order has' : `${orders.length} trade orders have`;
  await publishToPlayer(tx, building.ownerPlayerId, 'player.notification', {
    message: `${ended} ended. ${reason}`,
  });
}

/**
 * Puts up the offer of an order, unless it is still up. Returns why it could
 * not, having changed nothing.
 */
async function postOrder(
  ctx: GameContext,
  tx: Transaction,
  order: TradeOrderRow,
  /** Game time, ms. */
  now: number,
  /** Real time, ms: when it is due, so that a late server posts the same. */
  realNow: number,
): Promise<string | null> {
  if (openOfferOf(tx, order)) return null;
  const { worldId, ownerPlayerId, side, assetDefinitionId: assetId, quantity, price } = order;
  const { currency } = ctx.definitions.config.money;
  const [building] = await loadBuildings(tx, { id: order.buildingId, ownerPlayerId });
  if (!building || !isWorking(building, now)) return 'The trading post is not working.';
  const playerAccountId = await findPlayerAccountId(tx, worldId, ownerPlayerId);
  if (!playerAccountId) throw new Error(`Player ${ownerPlayerId} has no account`);
  const vaults = await loadVaults(ctx.definitions, tx, worldId, ownerPlayerId, now);

  let goods: { accountId: string; storeId: string | null } | undefined;
  if (side === 'sell') {
    // All of it from one store, so that it can go back there if nobody wants it.
    const sources = await suppliesFor(ctx.definitions, tx, building, now);
    const source = sources.find((s) => (s.holds[assetId] ?? 0) >= quantity);
    if (!source) {
      const name = assetName(ctx.definitions, assetId).toLowerCase();
      return `Not enough ${name} in ${building.drawFromId ? 'the store that it draws from' : 'any store that supplies it'}.`;
    }
    const store = memoryOf(tx).buildings.by('account', source.accountId).at(0);
    goods = { accountId: source.accountId, storeId: store?.id ?? null };
  } else if (payingVaults(vaults).reduce((sum, v) => sum + v.balance, 0) < price) {
    return 'Not enough coins.';
  }

  const escrowAccountId = await createEscrowAccount(tx, worldId);
  const entries: JournalEntry[] = goods
    ? transferEntries(goods.accountId, escrowAccountId, { [assetId]: quantity })
    : payOut(ctx.definitions, vaults, price, escrowAccountId);
  const given = goods
    ? { assetDefinitionId: assetId, quantity }
    : { assetDefinitionId: currency, quantity: price };
  const wanted = goods
    ? { assetDefinitionId: currency, quantity: price }
    : { assetDefinitionId: assetId, quantity };
  // Where proceeds go, and where coins that nobody took come back to.
  const moneyAccount = goods ? vaults[0] : payingVaults(vaults)[0];
  const offer = addRow(tx, tradeOffers, {
    worldId,
    sellerPlayerId: ownerPlayerId,
    recipientPlayerId: null,
    escrowAccountId,
    goodsFromBuildingId: goods?.storeId ?? null,
    goodsToBuildingId: goods ? null : building.id,
    moneyAccountId: moneyAccount?.accountId ?? null,
    postOrderId: order.id,
    createdAt: new Date(now),
    expiresAt: new Date(realNow + ctx.definitions.config.trade.orderHours * HOUR_MS),
  });
  await saveChanges(tx); // The lines refer to it.
  await tx.insert(tradeOfferLines).values([
    { ...given, side: 'offer', tradeOfferId: offer.id },
    { ...wanted, side: 'request', tradeOfferId: offer.id },
  ]);
  await postTransaction(tx, {
    worldId,
    type: 'TRADE_OFFER',
    actorPlayerId: ownerPlayerId,
    reference: { type: 'trade_offer', id: offer.id },
    description: `Trade order posted: ${side} ${quantity} × ${assetName(ctx.definitions, assetId)}`,
    gameTime: now,
    entries,
  });
  await publishToPlayer(tx, ownerPlayerId, 'player.assets.changed', {
    balances: await getBalances(tx, playerAccountId),
  });
  if (goods?.storeId) {
    await publishToPlayer(tx, ownerPlayerId, 'player.building.changed', {
      buildingId: goods.storeId,
    });
  }
  await announceTrade(tx, offer);
  return null;
}

/** Handler for TRADE_ORDER: posts it again, and waits for the next time. */
export async function runTradeOrder(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const order = memoryOf(tx).tradeOrders.get(event.entityId);
  const due = event.dueRealTime;
  if (!order?.nextPostAt || due === null || order.nextPostAt.getTime() > due) return;
  const problem = await postOrder(ctx, tx, order, event.dueGameTime, due);
  changeRow(tx, tradeOrders, order.id, { problem });
  skipTradeOrder(ctx, tx, event);
  await announceOrders(tx, order.ownerPlayerId);
}

/** Waits for the next time, without posting. */
export function skipTradeOrder(_ctx: GameContext, tx: Transaction, event: DueEvent): void {
  const order = memoryOf(tx).tradeOrders.get(event.entityId);
  if (!order?.repeatHours || event.dueRealTime === null) return;
  changeRow(tx, tradeOrders, order.id, {
    nextPostAt: new Date(event.dueRealTime + order.repeatHours * HOUR_MS),
  });
}

/**
 * Lets the market fill the offers of trade orders whose price it meets (spec
 * 10.7), at the market's price: what is left of a buy order's coins comes back.
 * Called whenever prices have moved, so players have until then to accept.
 */
export async function fillTradeOrders(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  /** Game time, ms. */
  now: number,
): Promise<void> {
  const realNow = ctx.wallClock.now().getTime();
  const commodities = new Map(commoditiesOf(ctx.definitions).map((c) => [c.id, c]));
  const posted = memoryOf(tx)
    .offers.by('world', worldId)
    .filter((o) => o.postOrderId !== null && o.expiresAt.getTime() > realNow)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || byId(a, b));
  for (const offer of posted) {
    const order = memoryOf(tx).tradeOrders.get(offer.postOrderId!);
    const commodity = order && commodities.get(order.assetDefinitionId);
    if (!order || !commodity) continue;
    const { ownerPlayerId, side, quantity, price } = order;
    const [building] = await loadBuildings(tx, { id: order.buildingId, ownerPlayerId });
    if (!building || !isWorking(building, now)) continue;
    // Who may not use the market by hand may not here either.
    const banks = await playersWithWorking(ctx, tx, worldId, [ownerPlayerId], (d) => !!d.market);
    if (!banks.has(ownerPlayerId)) continue;

    const trade = await quoteTrade(ctx, tx, worldId, commodity, { side, quantity, limit: price });
    const { quote } = trade;
    if (!quote.ok) continue;
    const vaults = preferring(
      await loadVaults(ctx.definitions, tx, worldId, ownerPlayerId, now),
      offer.moneyAccountId,
    );
    const { currency } = ctx.definitions.config.money;
    const goods = { [commodity.id]: quantity };
    const entries: JournalEntry[] = [];
    if (side === 'buy') {
      const held = countOf(await getBalances(tx, building.inventoryAccountId));
      if (held + quantity > definitionOf(ctx, building)!.tradeOrders!.capacity) continue;
      const change = price - quote.total;
      entries.push(
        ...transferEntries(offer.escrowAccountId, trade.mintAccountId, { [currency]: quote.total }),
        ...(change > 0
          ? deposit(ctx.definitions, vaults, change, offer.escrowAccountId, 'exceed')
          : []),
        ...transferEntries(trade.stockAccountId, building.inventoryAccountId, goods),
      );
    } else {
      if (spreadMoney(quote.total, vaults).left > 0) continue;
      entries.push(
        ...transferEntries(offer.escrowAccountId, trade.stockAccountId, goods),
        ...deposit(ctx.definitions, vaults, quote.total, trade.mintAccountId, 'refuse'),
      );
    }
    entries.push(...(await taxEntries(ctx, tx, worldId, trade.mintAccountId, quote.tax)));
    const what = `${side === 'buy' ? 'bought' : 'sold'} ${quantity} × ${commodity.name} for ${quote.total} coins`;
    await postTransaction(tx, {
      worldId,
      type: side === 'buy' ? 'MARKET_PURCHASE' : 'MARKET_SALE',
      actorPlayerId: ownerPlayerId,
      reference: { type: 'trade_offer', id: offer.id },
      description: `Trade order filled by the market: ${what}${taxNote(quote.tax)}`,
      gameTime: now,
      entries,
    });
    await settlePrice(ctx, tx, trade);
    await markClosed(tx, offer, 'accepted', now, 'Filled by the market.');

    const accountId = await findPlayerAccountId(tx, worldId, ownerPlayerId);
    await publishToPlayer(tx, ownerPlayerId, 'player.assets.changed', {
      balances: await getBalances(tx, accountId!),
    });
    await publishToPlayer(tx, ownerPlayerId, 'player.building.changed', {
      buildingId: building.id,
    });
    await publishToPlayer(tx, ownerPlayerId, 'player.notification', {
      message: `Your ${buildingName(ctx, building).toLowerCase()} ${what}.`,
    });
  }
}
