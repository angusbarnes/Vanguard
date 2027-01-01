import type { DbExecutor, Transaction, WorldRow } from '@vanguard/db';
import {
  assetName,
  commoditiesOf,
  marketPrice,
  purchaseCost,
  saleProceeds,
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
import { deposit, loadVaults, payingVault, payOut } from '../bank/accounts';
import {
  ensurePlayerAccount,
  findMarketAccountId,
  getBalances,
  getSystemAccountId,
  marketAccountId,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../battles/military';
import { playersWithWorking } from '../buildings/abilities';
import { statusAt } from '../buildings/records';
import type { GameContext } from '../context';
import { requireSpace, requireWarehouse } from '../logistics/stock';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { getWorldSettings } from '../world/settings';

/**
 * The commodities market (spec 10.6). Raw goods are zero-sum: the market sells
 * only what players have sold to it. Money is not: the market makes the coins
 * that it pays, and those that it is paid disappear.
 */

export async function getMarket(ctx: GameContext, world: WorldRow): Promise<MarketResponse> {
  const accountId = await findMarketAccountId(ctx.db, world.id);
  const stock = accountId ? await getBalances(ctx.db, accountId) : {};
  const terms = await marketTerms(ctx, ctx.db, world.id);
  return {
    spread: terms.spread,
    listings: commoditiesOf(ctx.definitions).map((r) => listingOf(terms, r, stock[r.id] ?? 0)),
  };
}

/** The terms of the market, with the spread as the world has it set now. */
async function marketTerms(
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
): Promise<DefinitionRegistry['config']['market']> {
  const { marketSpread } = await getWorldSettings(db, ctx.definitions, worldId);
  return { ...ctx.definitions.config.market, spread: marketSpread };
}

function listingOf(
  terms: DefinitionRegistry['config']['market'],
  { id, market }: ResourceDefinition,
  stock: number,
): MarketListing {
  if (!market) throw new Error(`"${id}" is not a commodity`);
  return {
    assetId: id,
    stock,
    sellPrice: marketPrice(market, terms, stock),
    buyPrice: stock > 0 ? marketPrice(market, terms, stock - 1) * (1 + terms.spread) : null,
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
    const terms = await marketTerms(ctx, tx, world.id);
    const stockAccountId = await marketAccountId(tx, world.id);
    const mintAccountId = await getSystemAccountId(tx, world.id, 'mint');
    const stock = (await getBalances(tx, stockAccountId))[assetId] ?? 0;

    const goods = { [assetId]: quantity };
    let coins: number;
    let left: number;
    if (side === 'sell') {
      coins = saleProceeds(market, terms, stock, quantity);
      left = stock + quantity;
      if (coins === 0) {
        throw new AppError(409, 'WORTH_NOTHING', 'So little of it is not worth a single coin.');
      }
      if (limit !== undefined && coins < limit) throw priceChanged(coins);
    } else {
      if (quantity > stock) {
        throw new AppError(
          409,
          'MARKET_SOLD_OUT',
          `The market only has ${stock.toLocaleString('en')} × ${name}.`,
        );
      }
      coins = purchaseCost(market, terms, stock, quantity);
      left = stock - quantity;
      if (limit !== undefined && coins > limit) throw priceChanged(coins);
      if (store) await requireSpace(ctx, tx, store, { goods, trophyIds: [] });
    }
    const vaults = await loadVaults(ctx.definitions, tx, world.id, playerId, now);
    const payment =
      side === 'sell'
        ? deposit(ctx.definitions, vaults, coins, mintAccountId, 'refuse')
        : payOut(ctx.definitions, payingVault(vaults), coins, mintAccountId);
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
    const listing = listingOf(terms, commodity, left);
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
