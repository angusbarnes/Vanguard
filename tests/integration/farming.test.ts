import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { players } from '@vanguard/db';
import type { OwnedBuilding } from '@vanguard/shared';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import {
  addPlayer,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Crops, sunflowers and animals. The rules of tags have unit tests. */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let admin: TestPlayer;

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
  admin = await addPlayer(t, 'Admin');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, admin.id));
  await give({ wood: 5000, iron: 5000 });
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

async function give(assets: Record<string, number>) {
  await alice.balances(); // Joins the world.
  const res = await admin.request('POST', '/api/admin/assets/adjust', {
    playerId: alice.id,
    assets,
    reason: 'setup',
  });
  expect(res.statusCode).toBe(200);
}

const place = async (buildingType: string, x: number, y: number) =>
  (await alice.mustBuild({ buildingType, x, y })).building;

async function pass(hours: number) {
  t.clock.advanceHours(hours);
  await runWorker(t, worldId);
}

const find = async (id: string): Promise<OwnedBuilding> =>
  (await alice.buildings()).buildings.find((b) => b.id === id)!;

it('grows the chosen crop from then on, and keeps what was grown before', async () => {
  const farm = await place('farm', 20, 10);
  expect(farm.production).toMatchObject({ assetId: 'potatoes', ratePerHour: 20 });
  await pass(2);
  const url = `/api/buildings/${farm.id}/crop`;
  const changed = await alice.request('POST', url, { cropId: 'wheat' });
  expect(changed.statusCode).toBe(200);
  expect(changed.json().building.production).toMatchObject({ assetId: 'wheat', stored: 0 });
  await pass(3);
  expect((await find(farm.id)).contents).toEqual({ potatoes: 40, wheat: 60 });

  const iron = await alice.request('POST', url, { cropId: 'iron' });
  expect(iron.json().error.code).toBe('CROP_NOT_AVAILABLE');
});

it('has sunflowers on every farm after three months, once', async () => {
  const farm = await place('farm', 20, 10);
  // Without the worker, which would go through every hour of these months.
  t.clock.advanceHours(24 * 89);
  expect((await find(farm.id)).contents.sunflowers).toBeUndefined();
  t.clock.advanceHours(24 * 2);
  expect((await find(farm.id)).contents.sunflowers).toBe(200);
  await alice.request('POST', `/api/buildings/${farm.id}/collect`, {});
  t.clock.advanceHours(24);
  expect((await find(farm.id)).contents.sunflowers).toBeUndefined();
  expect((await alice.balances()).sunflowers).toBe(200);
});

it('feeds animals with whatever counts as feed, wheat before corn', async () => {
  await place('farm', 20, 10);
  const coop = await place('chicken_farm', 21, 10);
  await pass(1);
  await pass(0.5);
  await give({ wheat: 6, corn: 20 });
  const set = await alice.request('POST', `/api/buildings/${coop.id}/recipe`, {
    recipeId: 'eggs',
  });
  expect(set.statusCode).toBe(200);
  expect(await alice.balances()).toMatchObject({ corn: 16 });
  expect((await alice.balances()).wheat ?? 0).toBe(0);
  await pass(1);
  expect((await find(coop.id)).contents).toEqual({ eggs: 20 });
  expect((await alice.balances()).corn).toBe(6);
});
