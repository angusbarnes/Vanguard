import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildings, players } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { MarketListing, MarketOrderRequest, OwnedBuilding } from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** The commodities market (spec 10.6): what it pays, what it has, and who may use it. */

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
  await t.ctx.db.transaction(async (tx) =>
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
const listing = async (assetId: string): Promise<MarketListing> =>
  (await alice.request('GET', '/api/market'))
    .json()
    .listings.find((l: MarketListing) => l.assetId === assetId);

describe('the market', () => {
  it('pays less the more it has, and sells only what it was sold', async () => {
    expect(await listing('iron')).toEqual({
      assetId: 'iron',
      stock: 0,
      sellPrice: 10,
      buyPrice: null,
    });
    const none = await order(bob, { side: 'buy', assetId: 'iron', quantity: 1 });
    expect(code(none)).toBe('MARKET_SOLD_OUT');

    const first = await mustOrder(alice, { side: 'sell', assetId: 'iron', quantity: 1000 });
    const second = await mustOrder(alice, { side: 'sell', assetId: 'iron', quantity: 1000 });
    expect(second).toBeLessThan(first);
    expect((await alice.balances()).coins).toBe(first + second);
    const { sellPrice, stock } = await listing('iron');
    expect(stock).toBe(2000);
    expect(sellPrice).toBeLessThan(10);

    // Bob has no coins until he sells something himself.
    const poor = await order(bob, { side: 'buy', assetId: 'iron', quantity: 100 });
    expect(code(poor)).toBe('INSUFFICIENT_ASSETS');
    const earned = await mustOrder(bob, { side: 'sell', assetId: 'wood', quantity: 1000 });
    const { iron } = await bob.balances();
    const paid = await mustOrder(bob, { side: 'buy', assetId: 'iron', quantity: 100 });
    expect(await bob.balances()).toMatchObject({ iron: iron! + 100, coins: earned - paid });
    expect((await listing('iron')).sellPrice).toBeGreaterThan(sellPrice);
    const all = await order(bob, { side: 'buy', assetId: 'iron', quantity: 1901 });
    expect(code(all)).toBe('MARKET_SOLD_OUT');
  });

  it('trades from and to a warehouse, with the money in the main inventory', async () => {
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
    expect((await alice.balances()).coins).toBe(earned - paid);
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
    expect(code(await order(alice, { ...sell, limit: 60 }))).toBe('PRICE_CHANGED');
    await mustOrder(alice, { ...sell, limit: 59 });
    const tooMuch = await order(alice, { ...sell, quantity: 1_000_000 });
    expect(code(tooMuch)).toBe('INSUFFICIENT_ASSETS');
    expect((await listing('wood')).stock).toBe(10);
  });
});
