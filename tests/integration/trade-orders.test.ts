import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { players } from '@vanguard/db';
import type { Trade, TradeOrder } from '@vanguard/shared';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { advanceMarket } from '../../apps/server/src/market/prices';
import { getWorldByKey } from '../../apps/server/src/world/service';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  stopCollections,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** The standing orders of trading posts (spec 10.7). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
let post: string;
let depot: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
/** Alice has a trading post with a warehouse by it, and Bob a trading post. Both have coins. */
beforeEach(async () => {
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  await alice.balances();
  await bob.balances();
  await alice.mustBuild(capitalAt(2, 10));
  await place(alice, 'bank', 4, 10);
  await bob.mustBuild(capitalAt(20, 10));
  await place(bob, 'bank', 22, 10);
  depot = await place(alice, 'warehouse', 2, 16);
  post = await place(alice, 'trading_post', 4, 16);
  await place(bob, 'trading_post', 22, 13);
  await pass(6);
  await stopCollections(t);
  for (const player of [alice, bob]) {
    await adjust(player, { iron: 3000, coins: 5000 });
  }
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const place = async (player: TestPlayer, buildingType: string, x: number, y: number) =>
  (await player.mustBuild({ buildingType, x, y })).building.id;
async function adjust(player: TestPlayer, assets: Record<string, number>) {
  const res = await bob.request('POST', '/api/admin/assets/adjust', {
    playerId: player.id,
    assets,
    reason: 'setup',
  });
  expect(res.statusCode).toBe(200);
}
async function pass(hours: number) {
  t.clock.advanceHours(hours);
  await runWorker(t, worldId);
}
/** The market moves its prices, and fills the orders that it can. */
async function marketStep() {
  t.clock.advanceHours(t.ctx.definitions.config.market.stepMinutes / 60);
  await advanceMarket(t.ctx, await getWorldByKey(t.ctx.db, GAME_WORLD_KEY));
}
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

const order = (body: Record<string, unknown>, player = alice, buildingId = post) =>
  player.request('POST', '/api/trade-orders', { buildingId, ...body });
const orders = async (player = alice): Promise<TradeOrder[]> =>
  (await player.request('GET', '/api/trade-orders')).json().orders;
const trades = async (player: TestPlayer): Promise<Trade[]> =>
  (await player.request('GET', '/api/trades')).json().trades;
const openTrades = async (player: TestPlayer) =>
  (await trades(player)).filter((x) => x.status === 'open');
const building = async (id: string) =>
  (await alice.buildings()).buildings.find((b) => b.id === id)!;
const iron = async () => (await alice.balances()).iron ?? 0;

describe('a sell order', () => {
  const sell = { side: 'sell', assetId: 'iron', quantity: 100, price: 900 };

  it('takes the goods from the store it draws from, and is gone once accepted', async () => {
    await alice.request('POST', `/api/buildings/${depot}/stock`, {
      direction: 'in',
      goods: { iron: 500 },
    });
    expect(
      (await alice.request('POST', `/api/buildings/${post}/links`, { drawFromId: depot }))
        .statusCode,
    ).toBe(200);
    const main = await iron();
    expect((await order(sell)).statusCode).toBe(201);
    expect((await building(depot)).contents).toEqual({ iron: 400 });
    expect(await iron()).toBe(main);
    expect(await orders()).toMatchObject([{ listed: true, problem: null, nextPostAt: null }]);

    const [offer] = await openTrades(bob);
    expect(offer).toMatchObject({
      recipient: null,
      offered: { goods: { iron: 100 } },
      requested: { goods: { coins: 900 } },
    });
    const coins = await alice.coins();
    const res = await bob.request('POST', `/api/trades/${offer!.id}/accept`, {});
    expect(res.statusCode).toBe(200);
    expect(await alice.coins()).toBe(coins + 900);
    expect(await orders()).toEqual([]);
  });

  it('is posted again only once its offer is gone, and only with the goods', async () => {
    const all = await iron();
    expect((await order({ ...sell, quantity: all, repeatHours: 4 })).statusCode).toBe(201);
    await pass(4);
    // Still up from last time.
    expect(await openTrades(bob)).toHaveLength(1);
    const [offer] = await openTrades(bob);
    await bob.request('POST', `/api/trades/${offer!.id}/accept`, {});
    await pass(4);
    expect(await openTrades(bob)).toEqual([]);
    expect(await orders()).toMatchObject([{ listed: false }]);
    expect((await orders())[0]!.problem).toContain('Not enough iron');

    await adjust(alice, { iron: all });
    await pass(4);
    expect(await openTrades(bob)).toHaveLength(1);
    expect(await orders()).toMatchObject([{ listed: true, problem: null }]);
  });

  it('that is posted once is refused when it cannot be', async () => {
    const res = await order({ ...sell, quantity: 1_000_000 });
    expect(code(res)).toBe('ORDER_NOT_POSTED');
    expect(await orders()).toEqual([]);
  });

  it('is filled by the market once it pays as much, after its price has moved', async () => {
    await marketStep(); // The market opens.
    expect((await order({ ...sell, price: 1 })).statusCode).toBe(201);
    const coins = await alice.coins();
    expect(await openTrades(bob)).toHaveLength(1);
    await marketStep();
    expect(await openTrades(bob)).toEqual([]);
    expect(await orders()).toEqual([]);
    // At the market's price, which is better than what was asked.
    expect(await alice.coins()).toBeGreaterThan(coins + 1);
    const [past] = (await trades(alice)).filter((x) => x.status === 'accepted');
    expect(past).toMatchObject({ recipient: null, closedReason: 'Filled by the market.' });
  });

  it('that asks more than the market pays waits for a player', async () => {
    await marketStep();
    await order({ ...sell, price: 1_000_000 });
    await marketStep();
    expect(await openTrades(bob)).toHaveLength(1);
  });
});

describe('a buy order', () => {
  const buy = { side: 'buy', assetId: 'iron', quantity: 100, price: 2000 };

  it('brings what a player sells to the post, from where it goes to its store', async () => {
    await alice.request('POST', `/api/buildings/${post}/links`, { deliverToId: depot });
    const coins = await alice.coins();
    expect((await order(buy)).statusCode).toBe(201);
    expect(await alice.coins()).toBe(coins - 2000);
    const [offer] = await openTrades(bob);
    expect((await bob.request('POST', `/api/trades/${offer!.id}/accept`, {})).statusCode).toBe(200);
    await pass(12);
    expect((await building(post)).contents).toEqual({ iron: 100 });
    await alice.request('POST', '/api/buildings/collect-all', {});
    expect((await building(depot)).contents).toEqual({ iron: 100 });
    expect((await building(post)).contents).toEqual({});
  });

  it('is filled by the market at its price, and the rest comes back', async () => {
    await marketStep();
    const coins = await alice.coins();
    expect((await order(buy)).statusCode).toBe(201);
    await marketStep();
    expect(await orders()).toEqual([]);
    expect((await building(post)).contents).toEqual({ iron: 100 });
    const paid = coins - (await alice.coins());
    expect(paid).toBeGreaterThan(0);
    expect(paid).toBeLessThan(2000);
  });

  it('gives back the coins when it is withdrawn, or its post is taken down', async () => {
    const coins = await alice.coins();
    await order(buy);
    const [made] = await orders();
    expect((await alice.request('DELETE', `/api/trade-orders/${made!.id}`)).statusCode).toBe(204);
    expect(await alice.coins()).toBe(coins);
    expect(await openTrades(bob)).toEqual([]);

    await order({ ...buy, repeatHours: 4 });
    expect((await alice.request('POST', `/api/buildings/${post}/dismantle`)).statusCode).toBe(200);
    expect(await alice.coins()).toBe(coins);
    expect(await orders()).toEqual([]);
    expect(await openTrades(bob)).toEqual([]);
  });
});

describe('trade orders', () => {
  const buy = { side: 'buy', assetId: 'iron', quantity: 1, price: 1 };

  it('are for trading posts of the player, for goods, and only so many', async () => {
    expect(code(await order(buy, alice, depot))).toBe('NO_TRADE_ORDERS');
    expect(code(await order(buy, bob))).toBe('BUILDING_NOT_FOUND');
    expect(code(await order({ ...buy, assetId: 'coins' }))).toBe('UNKNOWN_ASSET');
    const { max, capacity } = t.ctx.definitions.buildings.get('trading_post')!.tradeOrders!;
    expect(code(await order({ ...buy, quantity: capacity + 1 }))).toBe('ORDER_TOO_LARGE');
    for (let i = 0; i < max; i++) expect((await order(buy)).statusCode).toBe(201);
    expect(code(await order(buy))).toBe('TOO_MANY_ORDERS');
    // They do not count against the offers that are made by hand.
    expect(await openTrades(alice)).toHaveLength(max);
  });
});
