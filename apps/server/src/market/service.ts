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
import { readWorld } from '../world/queue';
import { requireRoom, requireWarehouse } from '../logistics/stock';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { loadPrices, pricesDayAgo, savePrice } from './prices';

/**
 * The commodities market (spec 10.6). It sells what players have sold to it and
 * what merchants bring. It makes the coins that it pays, and those that it is
 * paid disappear. How prices move by themselves is in `prices.ts`.
 */

export async function getMarket(ctx: GameContext, world: WorldRow): Promise<MarketResponse> {
  const stock = await readWorld(ctx, () => getMarketStock(ctx.db, world.id));
  const commodities = commoditiesOf(ctx.definitions);
  const priceOf = await loadPrices(ctx.db, world.id);
  const dayAgo = await pricesDayAgo(
    ctx,
    world.id,
    commodities.map((c) => c.id),
  );
  return {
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
  const commodity = ctx.definitions.resources.get(assetId);
  if (!commodity?.market) {
    throw new AppError(400, 'NOT_A_COMMODITY', 'The market trades in raw materials only.');
  }
  const { market } = commodity;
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
    const terms = ctx.definitions.config.market;
    const price = (await loadPrices(tx, world.id))(assetId);
    const stockAccountId = await marketAccountId(tx, world.id);
    const mintAccountId = await getSystemAccountId(tx, world.id, 'mint');
    const stock = (await getBalances(tx, stockAccountId))[assetId] ?? 0;

    const goods = { [assetId]: quantity };
    const quote = quoteOrder(market, terms, price, { side, quantity, limit }, stock);
    if (!quote.ok) {
      switch (quote.code) {
        case 'WORTH_NOTHING':
          throw new AppError(409, quote.code, 'So little of it is not worth a single coin.');
        case 'MARKET_SOLD_OUT':
          throw new AppError(
            409,
            quote.code,
            `The market only has ${stock.toLocaleString('en')} × ${name}.`,
          );
        case 'PRICE_CHANGED':
          throw priceChanged(quote.coins);
      }
    }
    const { coins, pressure } = quote;
    if (side === 'buy') {
      await requireRoom(ctx, tx, { worldId: world.id, playerId }, store, { goods, trophyIds: [] });
    }
    const vaults = await loadVaults(ctx.definitions, tx, world.id, playerId, now);
    const payment =
      side === 'sell'
        ? deposit(ctx.definitions, vaults, coins, mintAccountId, 'refuse')
        : payOut(ctx.definitions, vaults, coins, mintAccountId);
    await postTransaction(tx, {
      worldId: world.id,
      type: side === 'sell' ? 'MARKET_SALE' : 'MARKET_PURCHASE',
      actorPlayerId: playerId,
      description: `${side === 'sell' ? 'Sold' : 'Bought'} ${quantity} × ${name} for ${coins} coins`,
      gameTime: now,
      entries:
        side === 'sell'
          ? [...transferEntries(goodsAccountId, stockAccountId, goods), ...payment]
          : [...payment, ...transferEntries(stockAccountId, goodsAccountId, goods)],
    });
    const moved = { ...price, pressure };
    await savePrice(tx, moved);
    const listing = listingOf(
      terms,
      commodity,
      moved,
      side === 'sell' ? stock + quantity : stock - quantity,
    );
    const balances = await getBalances(tx, playerAccountId);
    await publishToWorld(tx, world.id, 'world.market.changed', listing);
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
    return { coins, listing, balances };
  });
}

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
