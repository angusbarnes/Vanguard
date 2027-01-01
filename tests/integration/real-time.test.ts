import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { assetTransactions, players, tradeOffers } from '@vanguard/db';
import { HOUR_MS } from '@vanguard/game-engine';
import type { Trade } from '@vanguard/shared';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { setPresence } from '../../apps/server/src/realtime/presence';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  mineAt,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Timers that follow real time, whatever the speed of the world (spec 5.6). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, alice.id));
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const pass = async (hours: number) => {
  t.clock.advanceHours(hours);
  await runWorker(t, worldId);
};
const setClock = async (change: { speedMultiplier?: number; paused?: boolean }) =>
  expect((await alice.request('PUT', '/api/admin/clock', change)).statusCode).toBe(200);

it('keeps the expiry of a trade offer where it was when the speed changes', async () => {
  await alice.mustBuild(capitalAt(5, 3));
  await alice.mustBuild({ buildingType: 'trading_post', x: 7, y: 3 });
  await pass(100);
  const before = await alice.balances();
  const madeAt = t.clock.now().getTime();
  const res = await alice.request('POST', '/api/trades', {
    offer: { goods: { iron: 10 } },
    request: {},
    hours: 2,
  });
  expect(res.statusCode).toBeLessThan(300);
  const offer = async () =>
    (await alice.request('GET', '/api/trades')).json<{ trades: Trade[] }>().trades[0]!;
  expect(Date.parse((await offer()).expiresAt)).toBe(madeAt + 2 * HOUR_MS);

  await setClock({ speedMultiplier: 60 });
  await pass(1); // Sixty game hours, but one of ours.
  expect((await offer()).status).toBe('open');
  await setClock({ paused: true });
  expect(Date.parse((await offer()).expiresAt)).toBe(madeAt + 2 * HOUR_MS);
  await pass(1.5); // It runs out while the world stands still.
  expect((await offer()).status).toBe('expired');
  expect((await t.ctx.db.select().from(tradeOffers))[0]?.status).toBe('expired');
  expect((await alice.balances()).iron).toBeGreaterThanOrEqual(before.iron!);
});

it('counts time away in real hours, and gets the same result however late', async () => {
  const limit = t.ctx.definitions.config.offlineCollectionHours;
  await setClock({ speedMultiplier: 10 });
  await alice.mustBuild(capitalAt(5, 3));
  await alice.mustBuild(mineAt(2, 0));
  await pass(1);
  await setPresence(t.ctx, worldId, alice.id, false);
  const leftAt = t.clock.now().getTime();
  // The worker sleeps through the whole of it.
  await pass(limit * 3);

  const collections = await t.ctx.db
    .select()
    .from(assetTransactions)
    .where(eq(assetTransactions.transactionType, 'COLLECTION'))
    .orderBy(assetTransactions.gameTime);
  // At speed 10, the game time of the last one is ten times the limit after leaving.
  expect(collections.at(-1)!.gameTime.getTime()).toBe(
    leftAt - HOUR_MS + 10 * HOUR_MS * (limit + 1),
  );
});
