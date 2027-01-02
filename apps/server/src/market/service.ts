import type { MarketPriceRow, Transaction, WorldRow } from '@vanguard/db';
import {
  assetName,
  commoditiesOf,
  marketPrice,
  quoteOrder,
  transferEntries,
  type DefinitionRegistry,
} from '@vanguard/game-engine';
import type {
  MarketListing,
  MarketOrderRequest,
  MarketOrderResponse,
  MarketResponse,
  ResourceDefinition,
} from '@vanguard/shared';
import { AppError } from '../api/errors';
import { deposit, loadVaults, payOut } from '../bank/accounts';
import {
  ensurePlayerAccount,
  getBalances,
  getMarketStock,
  getSystemAccountId,
  marketAccountId,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../world/commands';
import { playersWithWorking } from '../buildings/abilities';
import { statusAt } from '../buildings/records';
import type { GameContext } from '../context';
import { getWorldSettings } from '../world/settings';
import { readWorld } from '../world/queue';
import { requireRoom, requireWarehouse } from '../logistics/stock';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { loadPrices, pricesDayAgo, savePrice } from './prices';

/**
 * The commodities market (spec 10.6). It sells what players have sold to it and
 * what merchants bring. It makes the coins that it pays, and those that it is
 * paid disappear. How prices move by themselves is in `prices.ts`.
 */

/** A resource that the market trades in. */
type Commodity = ResourceDefinition & { market: NonNullable<ResourceDefinition['market']> };

export async function getMarket(ctx: GameContext, world: WorldRow): Promise<MarketResponse> {
  const stock = await readWorld(ctx, () => getMarketStock(ctx.db, world.id));
  const commodities = commoditiesOf(ctx.definitions);
  const priceOf = await loadPrices(ctx.db, world.id);
  const dayAgo = await pricesDayAgo(
    ctx,
    world.id,
    commodities.map((c) => c.id),
  );
  const { marketTaxPercent } = await getWorldSettings(ctx.db, ctx.definitions, world.id);
  return {
    taxPercent: marketTaxPercent,
    listings: commodities.map((c) => ({
      ...listingOf(ctx.definitions.config.market, c, priceOf(c.id), stock[c.id] ?? 0),
      dayAgo: dayAgo.get(c.id) ?? null,
    })),
  };
}

export function listingOf(
  terms: DefinitionRegistry['config']['market'],
  { id, market }: ResourceDefinition,
  price: MarketPriceRow,
  stock: number,
): MarketListing {
  if (!market) throw new Error(`"${id}" is not a commodity`);
  const { drift, pressure } = price;
  const spread = price.spread ?? market.spread;
  return {
    assetId: id,
    stock,
    sellPrice: marketPrice(market, terms, price),
    buyPrice:
      stock > 0
        ? marketPrice(market, terms, { drift, pressure: pressure - 1 }) * (1 + spread)
        : null,
    spread,
    drift,
    pressure,
  };
}

/** Sells goods to the market or buys them from it, at once and at today's price. */
export async function placeOrder(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  { side, assetId, quantity, warehouseId, limit }: MarketOrderRequest,
): Promise<MarketOrderResponse> {
  const commodity = commoditiesOf(ctx.definitions).find((c) => c.id === assetId);
  if (!commodity) {
    throw new AppError(400, 'NOT_A_COMMODITY', 'The market trades in raw materials only.');
  }
  const name = assetName(ctx.definitions, assetId);
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);

  return runInWorld(ctx, world.id, async (tx, now) => {
    const banks = await playersWithWorking(ctx, tx, world.id, [playerId], (d) => !!d.market);
    if (!banks.has(playerId)) {
      throw new AppError(409, 'NO_BANK', 'You need a finished, undamaged bank.');
    }
    const store = warehouseId
      ? await activeWarehouse(ctx, tx, playerId, warehouseId, now)
      : undefined;
    const goodsAccountId = store?.inventoryAccountId ?? playerAccountId;

    const goods = { [assetId]: quantity };
    const order = await quoteTrade(ctx, tx, world.id, commodity, { side, quantity, limit });
    const { quote } = order;
    if (!quote.ok) {
      switch (quote.code) {
        case 'WORTH_NOTHING':
          throw new AppError(409, quote.code, 'So little of it is not worth a single coin.');
        case 'MARKET_SOLD_OUT':
          throw new AppError(
            409,
            quote.code,
            `The market only has ${order.stock.toLocaleString('en')} × ${name}.`,
          );
        case 'PRICE_CHANGED':
          throw priceChanged(quote.total);
      }
    }
    const { total, tax } = quote;
    if (side === 'buy') {
      await requireRoom(ctx, tx, { worldId: world.id, playerId }, store, { goods, trophyIds: [] });
    }
    const vaults = await loadVaults(ctx.definitions, tx, world.id, playerId, now);
    const payment =
      side === 'sell'
        ? deposit(ctx.definitions, vaults, total, order.mintAccountId, 'refuse')
        : payOut(ctx.definitions, vaults, total, order.mintAccountId);
    await postTransaction(tx, {
      worldId: world.id,
      type: side === 'sell' ? 'MARKET_SALE' : 'MARKET_PURCHASE',
      actorPlayerId: playerId,
      description: `${side === 'sell' ? 'Sold' : 'Bought'} ${quantity} × ${name} for ${total} coins${taxNote(tax)}`,
      gameTime: now,
      entries: [
        ...(side === 'sell'
          ? [...transferEntries(goodsAccountId, order.stockAccountId, goods), ...payment]
          : [...payment, ...transferEntries(order.stockAccountId, goodsAccountId, goods)]),
        ...(await taxEntries(ctx, tx, world.id, order.mintAccountId, tax)),
      ],
    });
    const listing = await settlePrice(ctx, tx, order);
    const balances = await getBalances(tx, playerAccountId);
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
    return { coins: total, listing, balances };
  });
}

/** What an order on the market comes to at this moment, and what it is made with. */
export async function quoteTrade(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  commodity: Commodity,
  order: { side: 'buy' | 'sell'; quantity: number; limit?: number | undefined },
) {
  const terms = ctx.definitions.config.market;
  const price = (await loadPrices(tx, worldId))(commodity.id);
  const stockAccountId = await marketAccountId(tx, worldId);
  const mintAccountId = await getSystemAccountId(tx, worldId, 'mint');
  const stock = (await getBalances(tx, stockAccountId))[commodity.id] ?? 0;
  const { marketTaxPercent: taxPercent } = await getWorldSettings(tx, ctx.definitions, worldId);
  const quote = quoteOrder(commodity.market, terms, price, { ...order, taxPercent }, stock);
  return { worldId, commodity, ...order, price, stock, stockAccountId, mintAccountId, quote };
}

/** Moves the price by an order that has been carried out, and tells everyone. */
export async function settlePrice(
  ctx: GameContext,
  tx: Transaction,
  {
    worldId,
    commodity,
    side,
    quantity,
    price,
    stock,
    quote,
  }: Awaited<ReturnType<typeof quoteTrade>>,
): Promise<MarketListing> {
  if (!quote.ok) throw new Error('An order that was refused moves no price');
  const moved = { ...price, pressure: quote.pressure };
  await savePrice(tx, moved);
  const after = side === 'sell' ? stock + quantity : stock - quantity;
  const listing = listingOf(ctx.definitions.config.market, commodity, moved, after);
  await publishToWorld(tx, worldId, 'world.market.changed', listing);
  return listing;
}

/** The server's part of an order, out of the account that makes the market's coins. */
export async function taxEntries(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  mintAccountId: string,
  tax: number,
) {
  if (tax === 0) return [];
  const treasury = await getSystemAccountId(tx, worldId, 'treasury');
  return transferEntries(mintAccountId, treasury, { [ctx.definitions.config.money.currency]: tax });
}

export const taxNote = (tax: number) => (tax > 0 ? `, of which ${tax} market tax` : '');

const priceChanged = (coins: number) =>
  new AppError(
    409,
    'PRICE_CHANGED',
    `The price has changed meanwhile: it would be ${coins.toLocaleString('en')} coins now.`,
  );

async function activeWarehouse(
  ctx: GameContext,
  tx: Transaction,
  playerId: string,
  warehouseId: string,
  now: number,
) {
  const warehouse = await requireWarehouse(ctx, tx, playerId, warehouseId);
  if (statusAt(warehouse, now) !== 'active') {
    throw new AppError(409, 'BUILDING_NOT_READY', 'This building is still under construction.');
  }
  return warehouse;
}
