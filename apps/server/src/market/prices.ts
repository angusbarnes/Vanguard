import { and, eq, inArray, lt, lte, sql } from 'drizzle-orm';
import {
  marketPriceHistory,
  marketPrices,
  type DbExecutor,
  type MarketPriceRow,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import {
  commoditiesOf,
  createRandom,
  DAY_MS,
  HOUR_MS,
  marketPrice,
  merchantDelivery,
  MINUTE_MS,
  stepPrice,
  transferEntries,
} from '@vanguard/game-engine';
import { MARKET_RANGES, type MarketHistoryResponse, type MarketRange } from '@vanguard/shared';
import { getBalances, getSystemAccountId, marketAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../world/commands';
import { newMarketSeed } from '../battles/seeds';
import type { GameContext } from '../context';
import { publishToWorld } from '../realtime/publish';
import { fillTradeOrders } from '../trade/orders';
import { getWorldSettings } from '../world/settings';

/**
 * The prices of the commodities market over time (spec 10.6). They follow real
 * time (spec 5.6): a step is due at every full five minutes, also while the game
 * is paused. Writers take a turn in the world.
 */

/** Real days that every step is kept, and then one an hour, for the charts. */
const KEEP_STEPS_DAYS = 2;
const KEEP_HOURS_DAYS = 31;
/** A market opens as if it had been there this long, so that it has a past to look at. */
const PAST_DAYS = MARKET_RANGES.month.hours / 24;
/** Rows per insert: Postgres takes no more than 65,535 values. */
const INSERT_ROWS = 5_000;

/** The price of a commodity, as it is before anything has happened to it. */
const atRest = (worldId: string, assetId: string): MarketPriceRow => ({
  worldId,
  assetId,
  drift: 0,
  trend: 0,
  pressure: 0,
  spread: null,
  target: null,
  steppedAt: null,
});

/** Looks up the price of any commodity. */
export async function loadPrices(
  db: DbExecutor,
  worldId: string,
): Promise<(assetId: string) => MarketPriceRow> {
  const rows = await db.select().from(marketPrices).where(eq(marketPrices.worldId, worldId));
  const byId = new Map(rows.map((r) => [r.assetId, r]));
  return (assetId) => byId.get(assetId) ?? atRest(worldId, assetId);
}

export async function savePrice(tx: Transaction, row: MarketPriceRow): Promise<void> {
  await tx
    .insert(marketPrices)
    .values(row)
    .onConflictDoUpdate({ target: [marketPrices.worldId, marketPrices.assetId], set: row });
}

/**
 * Takes all price steps that are due, and has merchants deliver once an hour.
 * However late it runs, every step is taken, so the market goes on while the
 * server is down. Returns how many steps the latest commodity was behind.
 */
export async function advanceMarket(ctx: GameContext, world: WorldRow): Promise<number> {
  const { definitions } = ctx;
  const terms = definitions.config.market;
  const commodities = commoditiesOf(definitions);
  const stepMs = terms.stepMinutes * MINUTE_MS;
  const realNow = ctx.wallClock.now().getTime();
  const until = Math.floor(realNow / stepMs) * stepMs;
  const isBehind = ({ steppedAt }: MarketPriceRow) => !steppedAt || steppedAt.getTime() < until;
  // Most of the time there is nothing to do, and no reason to lock the world.
  const before = await loadPrices(ctx.db, world.id);
  if (!commodities.some((c) => isBehind(before(c.id)))) return 0;

  return runInWorld(ctx, world.id, async (tx, now) => {
    const priceOf = await loadPrices(tx, world.id);
    const { marketDrift } = await getWorldSettings(tx, definitions, world.id);
    const random = marketDrift ? createRandom(newMarketSeed()) : null;
    const stockAccountId = await marketAccountId(tx, world.id);
    const stock = await getBalances(tx, stockAccountId);
    const points: (typeof marketPriceHistory.$inferInsert)[] = [];
    const delivered: Record<string, number> = {};
    let most = 0;

    for (const { id: assetId, market } of commodities) {
      const row = priceOf(assetId);
      if (!isBehind(row)) continue;
      const from = row.steppedAt?.getTime() ?? until - PAST_DAYS * DAY_MS;
      let state: Pick<MarketPriceRow, 'drift' | 'trend' | 'pressure'> = row;
      for (let at = from + stepMs; at <= until; at += stepMs) {
        state = stepPrice(market, terms, state, { at, random, target: row.target });
        if (isKept(at, realNow)) {
          points.push({
            worldId: world.id,
            assetId,
            at: new Date(at),
            price: marketPrice(market, terms, state),
          });
        }
      }
      most = Math.max(most, (until - from) / stepMs);
      await savePrice(tx, { ...row, ...state, steppedAt: new Date(until) });

      const hours = Math.floor(until / HOUR_MS) - Math.floor(from / HOUR_MS);
      const goods = merchantDelivery(market, terms, stock[assetId] ?? 0, hours);
      if (goods > 0) delivered[assetId] = goods;
    }

    for (let i = 0; i < points.length; i += INSERT_ROWS) {
      await tx
        .insert(marketPriceHistory)
        .values(points.slice(i, i + INSERT_ROWS))
        .onConflictDoNothing();
    }
    if (Object.keys(delivered).length > 0) {
      await postTransaction(tx, {
        worldId: world.id,
        type: 'MARKET_DELIVERY',
        actorPlayerId: null,
        description: 'Merchants brought goods to the market',
        gameTime: now,
        entries: transferEntries(
          await getSystemAccountId(tx, world.id, 'merchants'),
          stockAccountId,
          delivered,
        ),
      });
    }
    await publishToWorld(tx, world.id, 'world.market.moved', {});
    await fillTradeOrders(ctx, tx, world.id, now);
    return most;
  });
}

const isKept = (at: number, now: number): boolean =>
  at > now - KEEP_STEPS_DAYS * DAY_MS ||
  (at > now - KEEP_HOURS_DAYS * DAY_MS && at % HOUR_MS === 0);

const isEvery = (minutes: number) =>
  sql`extract(epoch from ${marketPriceHistory.at})::bigint % ${minutes * 60} = 0`;

/** Deletes the steps that no chart shows any more. Returns how many. */
export async function purgeMarketHistory(
  ctx: Pick<GameContext, 'db' | 'wallClock'>,
): Promise<number> {
  const now = ctx.wallClock.now().getTime();
  const old = (days: number) => lt(marketPriceHistory.at, new Date(now - days * DAY_MS));
  const removed = await ctx.db
    .delete(marketPriceHistory)
    .where(
      sql`${old(KEEP_HOURS_DAYS)} or (${old(KEEP_STEPS_DAYS)} and not (${isEvery(HOUR_MS / MINUTE_MS)}))`,
    )
    .returning({ at: marketPriceHistory.at });
  return removed.length;
}

export async function getPriceHistory(
  ctx: GameContext,
  worldId: string,
  assetId: string,
  range: MarketRange,
): Promise<MarketHistoryResponse> {
  const { hours, everyMinutes } = MARKET_RANGES[range];
  const since = new Date(ctx.wallClock.now().getTime() - hours * HOUR_MS);
  const rows = await ctx.db
    .select({ at: marketPriceHistory.at, price: marketPriceHistory.price })
    .from(marketPriceHistory)
    .where(
      and(
        eq(marketPriceHistory.worldId, worldId),
        eq(marketPriceHistory.assetId, assetId),
        sql`${marketPriceHistory.at} >= ${since.toISOString()}`,
        isEvery(everyMinutes),
      ),
    )
    .orderBy(marketPriceHistory.at);
  return { points: rows.map((r) => ({ at: r.at.toISOString(), price: r.price })) };
}

/** What the market paid for these a real day ago. */
export async function pricesDayAgo(
  ctx: GameContext,
  worldId: string,
  assetIds: readonly string[],
): Promise<Map<string, number>> {
  const then = new Date(ctx.wallClock.now().getTime() - DAY_MS);
  const rows = await ctx.db
    .selectDistinctOn([marketPriceHistory.assetId], {
      assetId: marketPriceHistory.assetId,
      price: marketPriceHistory.price,
    })
    .from(marketPriceHistory)
    .where(
      and(
        eq(marketPriceHistory.worldId, worldId),
        inArray(marketPriceHistory.assetId, [...assetIds]),
        lte(marketPriceHistory.at, then),
      ),
    )
    .orderBy(marketPriceHistory.assetId, sql`${marketPriceHistory.at} desc`);
  return new Map(rows.map((r) => [r.assetId, r.price]));
}
