import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildings, marketPriceHistory, players, worldSettingChanges } from '@vanguard/db';
import { commoditiesOf, marketTax, normalStock, transferEntries } from '@vanguard/game-engine';
import type {
  AdminMarketResponse,
  EconomyResponse,
  MarketHistoryResponse,
  MarketOrderRequest,
  MarketResponse,
  OwnedBuilding,
} from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { advanceMarket, purgeMarketHistory } from '../../apps/server/src/market/prices';
import { getWorldByKey } from '../../apps/server/src/world/service';
import { inTurn } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  type TestPlayer,
  stopCollections,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/**
 * The commodities market (spec 10.6): what it pays, what it has, who may use it, and
 * how its prices move by themselves. Until `advance` runs, they are at rest.
 */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
let depot: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
/** Alice and Bob have a capital and a bank each, and Alice a warehouse. */
beforeEach(async () => {
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  for (const player of [alice, bob]) {
    await player.balances();
    const res = await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: player.id,
      assets: { wood: 5000, iron: 5000 },
      reason: 'setup',
    });
    expect(res.statusCode).toBe(200);
  }
  await alice.mustBuild(capitalAt(2, 10));
  depot = await place(alice, 'warehouse', 2, 16);
  await place(alice, 'bank', 4, 10);
  await bob.mustBuild(capitalAt(20, 10));
  await place(bob, 'bank', 22, 10);
  t.clock.advanceHours(2);
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const place = async (player: TestPlayer, buildingType: string, x: number, y: number) =>
  (await player.mustBuild({ buildingType, x, y })).building.id;
const find = async (player: TestPlayer, id: string): Promise<OwnedBuilding> =>
  (await player.buildings()).buildings.find((b) => b.id === id)!;
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

async function fill(buildingId: string, assets: Record<string, number>) {
  const [row] = await t.ctx.db.select().from(buildings).where(eq(buildings.id, buildingId));
  await inTurn(t.ctx, async (tx) =>
    postTransaction(tx, {
      worldId,
      type: 'ADMIN_ADJUSTMENT',
      actorPlayerId: null,
      description: 'setup',
      gameTime: t.clock.now().getTime(),
      entries: transferEntries(
        await getSystemAccountId(tx, worldId, 'admin'),
        row!.inventoryAccountId,
        assets,
      ),
    }),
  );
}
const order = (player: TestPlayer, body: MarketOrderRequest) =>
  player.request('POST', '/api/market/orders', body);
async function mustOrder(player: TestPlayer, body: MarketOrderRequest): Promise<number> {
  const res = await order(player, body);
  if (res.statusCode !== 200) throw new Error(res.body);
  return res.json().coins;
}
const listing = async (assetId: string) =>
  (await alice.request('GET', '/api/market'))
    .json<MarketResponse>()
    .listings.find((l) => l.assetId === assetId)!;
const advance = async () => advanceMarket(t.ctx, await getWorldByKey(t.ctx.db, GAME_WORLD_KEY));
const terms = () => t.ctx.definitions.config.market;
const ironMarket = () => t.ctx.definitions.resources.get('iron')!.market!;
const stepHours = () => terms().stepMinutes / 60;
const maxStep = () => 1 + terms().maxStepPercent / 100 + 1e-9;

describe('the market', () => {
  it('pays less the more it is sold, and sells only what it has', async () => {
    const { basePrice, spread } = ironMarket();
    expect(await listing('iron')).toEqual({
      assetId: 'iron',
      stock: 0,
      sellPrice: basePrice,
      buyPrice: null,
      spread,
      drift: 0,
      pressure: 0,
      dayAgo: null,
    });
    const none = await order(bob, { side: 'buy', assetId: 'iron', quantity: 1 });
    expect(code(none)).toBe('MARKET_SOLD_OUT');

    const first = await mustOrder(alice, { side: 'sell', assetId: 'iron', quantity: 1000 });
    const second = await mustOrder(alice, { side: 'sell', assetId: 'iron', quantity: 1000 });
    expect(second).toBeLessThan(first);
    expect(await alice.coins()).toBe(first + second);
    const { sellPrice, stock } = await listing('iron');
    expect(stock).toBe(2000);
    expect(sellPrice).toBeLessThan(basePrice);

    // Bob has no coins until he sells something himself.
    const poor = await order(bob, { side: 'buy', assetId: 'iron', quantity: 100 });
    expect(code(poor)).toBe('INSUFFICIENT_ASSETS');
    const earned = await mustOrder(bob, { side: 'sell', assetId: 'wood', quantity: 1000 });
    const { iron } = await bob.balances();
    const paid = await mustOrder(bob, { side: 'buy', assetId: 'iron', quantity: 100 });
    expect((await bob.balances()).iron).toBe(iron! + 100);
    expect(await bob.coins()).toBe(earned - paid);
    expect((await listing('iron')).sellPrice).toBeGreaterThan(sellPrice);
    const all = await order(bob, { side: 'buy', assetId: 'iron', quantity: 1901 });
    expect(code(all)).toBe('MARKET_SOLD_OUT');
  });

  it('trades from and to a warehouse, with the money in an account', async () => {
    await fill(depot, { copper: 99_900 });
    const earned = await mustOrder(alice, {
      side: 'sell',
      assetId: 'copper',
      quantity: 900,
      warehouseId: depot,
    });
    expect((await find(alice, depot)).contents).toEqual({ copper: 99_000 });
    const buy = { side: 'buy', assetId: 'copper', quantity: 500, warehouseId: depot } as const;
    const paid = await mustOrder(alice, buy);
    expect((await find(alice, depot)).contents).toEqual({ copper: 99_500 });
    expect(await alice.coins()).toBe(earned - paid);
    await fill(depot, { iron: 400 });
    expect(code(await order(alice, { ...buy, quantity: 101 }))).toBe('WAREHOUSE_FULL');
    expect(code(await order(bob, buy))).toBe('BUILDING_NOT_FOUND');
  });

  it('takes raw materials only, at a price the player agrees to, from those with a bank', async () => {
    const carol = await addPlayer(t, 'Carol');
    await carol.balances();
    const sell = { side: 'sell', assetId: 'wood', quantity: 10 } as const;
    expect(code(await order(carol, sell))).toBe('NO_BANK');
    expect(code(await order(alice, { ...sell, assetId: 'coins' }))).toBe('NOT_A_COMMODITY');
    expect(code(await order(alice, { ...sell, assetId: 'food' }))).toBe('NOT_A_COMMODITY');
    // 59 coins, of which one is the tax.
    expect(code(await order(alice, { ...sell, limit: 59 }))).toBe('PRICE_CHANGED');
    await mustOrder(alice, { ...sell, limit: 58 });
    const tooMuch = await order(alice, { ...sell, quantity: 1_000_000 });
    expect(code(tooMuch)).toBe('INSUFFICIENT_ASSETS');
    expect((await listing('wood')).stock).toBe(10);
  });
});

describe('the market tax', () => {
  const report = async () =>
    (await bob.request('GET', '/api/admin/economy')).json<EconomyResponse>();
  const setTax = (marketTaxPercent: number) =>
    bob.request('PUT', '/api/admin/settings', { changes: { marketTaxPercent }, reason: 'test' });

  it('goes to the server from every order, as an admin sets it', async () => {
    const { marketTaxPercent } = t.ctx.definitions.config;
    expect((await alice.request('GET', '/api/market')).json<MarketResponse>().taxPercent).toBe(
      marketTaxPercent,
    );
    expect((await setTax(10)).statusCode).toBe(200);

    const got = await mustOrder(alice, { side: 'sell', assetId: 'iron', quantity: 1000 });
    const sold = (await report()).treasury;
    // A tenth of what the goods went for, and the player gets the rest.
    expect(sold.marketTax).toBe(marketTax(got + sold.marketTax, 10));
    expect(await alice.coins()).toBe(got);

    const paid = await mustOrder(alice, { side: 'buy', assetId: 'iron', quantity: 100 });
    expect(await alice.coins()).toBe(got - paid);
    const { treasury, days, supply } = await report();
    expect(treasury.marketTax).toBeGreaterThan(sold.marketTax);
    expect(treasury.coins).toBe(treasury.marketTax);
    // The books add up: what players hold is what was made, less what was taken.
    const [today] = days;
    expect(supply).toBe(today!.created - today!.destroyed - today!.marketTax);

    expect((await setTax(0)).statusCode).toBe(200);
    await mustOrder(alice, { side: 'sell', assetId: 'iron', quantity: 100 });
    expect((await report()).treasury).toEqual(treasury);
  });
});

describe('over time', () => {
  it('opens with a past and a stock, and then moves in small steps of real time', async () => {
    await advance();
    for (const range of ['day', 'week', 'month'] as const) {
      const { points } = (
        await alice.request('GET', `/api/market/iron/history?range=${range}`)
      ).json<MarketHistoryResponse>();
      expect(points.length).toBeGreaterThan(100);
      expect(points.at(-1)!.at > points[0]!.at).toBe(true);
    }
    const before = await listing('iron');
    expect(before.dayAgo).not.toBeNull();
    expect(before.stock).toBe(normalStock(ironMarket(), terms()));

    expect(await advance()).toBe(0);
    expect((await bob.request('PUT', '/api/admin/clock', { paused: true })).statusCode).toBe(200);
    t.clock.advanceHours(stepHours());
    expect(await advance()).toBe(1);
    const after = await listing('iron');
    expect(after.sellPrice).not.toBe(before.sellPrice);
    const ratio = after.sellPrice / before.sellPrice;
    expect(Math.max(ratio, 1 / ratio)).toBeLessThanOrEqual(maxStep());
  });

  it('loses money on a round trip within a step, and recovers from a sale', async () => {
    await advance();
    await mustOrder(alice, { side: 'sell', assetId: 'wood', quantity: 2000 });
    const paid = await mustOrder(alice, { side: 'buy', assetId: 'iron', quantity: 500 });
    t.clock.advanceHours(stepHours());
    await advance();
    const got = await mustOrder(alice, { side: 'sell', assetId: 'iron', quantity: 500 });
    expect(got).toBeLessThan(paid);

    const { pressure } = await listing('wood');
    t.clock.advanceHours(5 * terms().pressureHalfLifeHours);
    await advance();
    expect((await listing('wood')).pressure).toBeLessThan(pressure / 10);
  });

  it('has merchants restock what is bought, but never beyond the normal stock', async () => {
    await advance();
    const normal = normalStock(ironMarket(), terms());
    await mustOrder(alice, { side: 'sell', assetId: 'wood', quantity: 3000 });
    await mustOrder(alice, { side: 'buy', assetId: 'iron', quantity: 300 });
    t.clock.advanceHours(1);
    await advance();
    const { stock } = await listing('iron');
    expect(stock).toBeGreaterThan(normal - 300);
    t.clock.advanceHours(100);
    await advance();
    expect((await listing('iron')).stock).toBe(normal);
    // Bought by nobody, so there is more wood than normal, and nobody takes it away.
    expect((await listing('wood')).stock).toBeGreaterThanOrEqual(3000);
  });

  it('thins out the history with age, and keeps what the charts show', async () => {
    await advance();
    const points = async (range: string) =>
      (
        await alice.request('GET', `/api/market/iron/history?range=${range}`)
      ).json<MarketHistoryResponse>().points;
    await stopCollections(t);
    t.clock.advanceHours(24 * 10);
    await advance();
    const before = await Promise.all(['day', 'week', 'month'].map(points));
    const count = () => t.ctx.db.$count(marketPriceHistory);
    const rows = await count();
    expect(await purgeMarketHistory(t.ctx)).toBeGreaterThan(0);
    expect(await count()).toBeLessThan(rows);
    expect(await Promise.all(['day', 'week', 'month'].map(points))).toEqual(before);
    expect(await purgeMarketHistory(t.ctx)).toBe(0);
  });
});

describe('an admin', () => {
  const change = (player: TestPlayer, changes: object, assetId = 'iron') =>
    player.request('PUT', `/api/admin/market/${assetId}`, { changes, reason: 'Testing' });
  const iron = async () =>
    (await bob.request('GET', '/api/admin/market'))
      .json<AdminMarketResponse>()
      .commodities.find((c) => c.assetId === 'iron')!;

  it('sets a price, a target, a spread and the stock, with a record of it', async () => {
    await advance();
    await mustOrder(alice, { side: 'sell', assetId: 'iron', quantity: 1000 });
    const { stock } = await iron();
    const res = await change(bob, { price: 25, target: 30, spread: 0.3, stock: -100 });
    expect(res.statusCode).toBe(200);
    const now = await iron();
    expect(now.sellPrice).toBeCloseTo(25);
    expect(now.target).toBeCloseTo(30);
    expect(now.spread).toBe(0.3);
    expect(now.stock).toBe(stock - 100);
    const records = await t.ctx.db.select().from(worldSettingChanges);
    expect(records.map((r) => r.key)).toEqual(['market:iron']);

    expect((await change(bob, { target: null, spread: null })).statusCode).toBe(200);
    expect(await iron()).toMatchObject({ target: null, spread: ironMarket().spread });
  });

  it('is the only one who may, and cannot break the rules of the market', async () => {
    expect((await change(alice, { price: 25 })).statusCode).toBe(403);
    expect((await alice.request('GET', '/api/admin/market')).statusCode).toBe(403);
    expect(code(await change(bob, { spread: terms().maxStepPercent / 100 }))).toBe(
      'SPREAD_TOO_SMALL',
    );
    expect(code(await change(bob, { stock: -1 }))).toBe('MARKET_SOLD_OUT');
    expect(code(await change(bob, { price: 5 }, 'coins'))).toBe('NOT_A_COMMODITY');
    for (const wrong of [{}, { price: 0 }, { nonsense: 1 }]) {
      expect((await change(bob, wrong)).statusCode).toBe(400);
    }
  });

  it('can stop the random movement, so that prices go to their target', async () => {
    const off = { changes: { marketDrift: false }, reason: 'Testing' };
    expect((await bob.request('PUT', '/api/admin/settings', off)).statusCode).toBe(200);
    await advance();
    const { basePrice } = ironMarket();
    expect((await iron()).sellPrice).toBeCloseTo(basePrice);
    await change(bob, { target: basePrice * 1.2 });
    await stopCollections(t);
    t.clock.advanceHours(20 * terms().targetHalfLifeHours);
    await advance();
    expect((await iron()).sellPrice).toBeCloseTo(basePrice * 1.2, 2);
    for (const { id, market } of commoditiesOf(t.ctx.definitions)) {
      if (id === 'iron' || market.season) continue;
      expect((await listing(id)).sellPrice).toBeCloseTo(market.basePrice);
    }
  });
});
