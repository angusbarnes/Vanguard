import type { WorldRow } from '@vanguard/db';
import {
  assetName,
  commoditiesOf,
  driftAtPrice,
  normalStock,
  seasonalDrift,
  transferEntries,
} from '@vanguard/game-engine';
import type { AdminMarketResponse, UpdateCommodityRequest } from '@vanguard/shared';
import { AppError } from '../api/errors';
import {
  findMarketAccountId,
  getBalances,
  getSystemAccountId,
  marketAccountId,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../battles/military';
import type { GameContext } from '../context';
import { publishToWorld } from '../realtime/publish';
import { recordChanges } from '../world/settings';
import { loadPrices, savePrice } from './prices';
import { listingOf } from './service';

/** What an admin sees of the market, and does to it (spec 22.6). */

export async function getAdminMarket(
  ctx: GameContext,
  world: WorldRow,
): Promise<AdminMarketResponse> {
  const terms = ctx.definitions.config.market;
  const accountId = await findMarketAccountId(ctx.db, world.id);
  const stock = accountId ? await getBalances(ctx.db, accountId) : {};
  const priceOf = await loadPrices(ctx.db, world.id);
  const now = ctx.wallClock.now().getTime();
  return {
    commodities: commoditiesOf(ctx.definitions).map((commodity) => {
      const { id, market } = commodity;
      const row = priceOf(id);
      return {
        ...listingOf(terms, commodity, row, stock[id] ?? 0),
        normalPrice: market.basePrice * Math.exp(seasonalDrift(market, now)),
        target: row.target === null ? null : market.basePrice * Math.exp(row.target),
        defaultSpread: market.spread,
        normalStock: normalStock(market, terms),
      };
    }),
  };
}

export async function updateCommodity(
  ctx: GameContext,
  world: WorldRow,
  adminId: string,
  assetId: string,
  { changes, reason }: UpdateCommodityRequest,
): Promise<AdminMarketResponse> {
  const terms = ctx.definitions.config.market;
  const market = ctx.definitions.resources.get(assetId)?.market;
  if (!market) {
    throw new AppError(404, 'NOT_A_COMMODITY', 'The market does not trade in that.');
  }
  const { price, target, spread, stock = 0 } = changes;
  // Otherwise a player could buy just before a price step and sell right after it.
  if (typeof spread === 'number' && spread <= terms.maxStepPercent / 100) {
    throw new AppError(
      400,
      'SPREAD_TOO_SMALL',
      `The spread must be more than ${terms.maxStepPercent}%, which a price can move at once.`,
    );
  }
  await runInWorld(ctx, world.id, async (tx, now) => {
    const row = (await loadPrices(tx, world.id))(assetId);
    await savePrice(tx, {
      ...row,
      // An old trend would carry on from the new price.
      ...(price !== undefined && {
        drift: driftAtPrice(market, terms, row.pressure, price),
        trend: 0,
      }),
      ...(target !== undefined && {
        target: target === null ? null : Math.log(target / market.basePrice),
      }),
      ...(spread !== undefined && { spread }),
    });
    if (stock !== 0) {
      const stockAccountId = await marketAccountId(tx, world.id);
      const has = (await getBalances(tx, stockAccountId))[assetId] ?? 0;
      if (has + stock < 0) {
        throw new AppError(409, 'MARKET_SOLD_OUT', `The market only has ${has}.`);
      }
      await postTransaction(tx, {
        worldId: world.id,
        type: 'ADMIN_ADJUSTMENT',
        actorPlayerId: adminId,
        description: `Market stock of ${assetName(ctx.definitions, assetId)}: ${reason}`,
        gameTime: now,
        entries: transferEntries(await getSystemAccountId(tx, world.id, 'admin'), stockAccountId, {
          [assetId]: stock,
        }),
      });
    }
    await recordChanges(ctx, tx, world.id, adminId, { [`market:${assetId}`]: changes }, reason);
    await publishToWorld(tx, world.id, 'world.market.moved', {});
  });
  return getAdminMarket(ctx, world);
}
