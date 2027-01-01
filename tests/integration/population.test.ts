import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { buildings, players } from '@vanguard/db';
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

/** Farms, houses, the food people eat and the builders they allow. The rules have unit tests. */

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
  await adjust({ wood: 5000, iron: 5000 });
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

async function adjust(assets: Record<string, number>) {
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

const own = async () => (await alice.buildings()).buildings;
const find = async (id: string): Promise<OwnedBuilding> => (await own()).find((b) => b.id === id)!;
const people = async () => (await own()).reduce((sum, b) => sum + b.population, 0);
const food = async () => (await alice.balances()).potatoes ?? 0;

/** A capital, a farm too far from it to be collected, and two houses. */
async function settle() {
  await place('capital', 5, 3);
  const farm = await place('farm', 20, 10);
  await place('house', 6, 3);
  await place('house', 7, 3);
  return farm.id;
}

it('lets nobody build houses before they have a farm, nor huts before they have people', async () => {
  await place('capital', 5, 3);
  const house = await alice.build({ buildingType: 'house', x: 6, y: 3 });
  expect(house.statusCode).toBe(409);
  expect(house.json().error.code).toBe('BUILDING_REQUIRED');

  await place('farm', 8, 3);
  await place('house', 6, 3);
  const hut = await alice.build({ buildingType: 'builders_hut', x: 9, y: 3 });
  expect(hut.json().error.code).toBe('PEOPLE_REQUIRED');
});

it('fills houses that are fed from the farm store, and then from the inventory', async () => {
  const farm = await settle();
  await pass(1);
  expect(await people()).toBe(20);
  // 20 grown, 2 eaten.
  expect((await find(farm)).contents.potatoes).toBe(18);

  for (let hour = 2; hour <= 5; hour++) await pass(1);
  expect(await people()).toBe(100);
  expect((await find(farm)).contents.potatoes).toBe(70);
  expect(await food()).toBe(0);

  expect((await alice.request('POST', `/api/buildings/${farm}/collect`, {})).statusCode).toBe(200);
  expect(await food()).toBe(70);
  await pass(1);
  expect(await food()).toBe(60);
  expect(await people()).toBe(100);
});

it("gives a builder for every 100 people with a hut, and takes it away when they're hungry", async () => {
  const farm = await settle();
  for (let hour = 1; hour <= 5; hour++) await pass(1);

  await place('builders_hut', 8, 3);
  const second = await alice.build({ buildingType: 'builders_hut', x: 9, y: 3 });
  expect(second.json().error.code).toBe('PEOPLE_REQUIRED');
  await pass(0.5);

  // Six projects at once: the hut is the sixth builder.
  const now = async () =>
    Promise.all([10, 11, 12, 13, 14, 15, 16].map((x) => place('outpost', x, 3))).then((built) =>
      built.map((b) => Date.parse(b.constructionStartedAt)),
    );
  const starts = await now();
  const ordered = t.clock.now().getTime();
  expect(starts.filter((at) => at <= ordered)).toHaveLength(6);

  // Without the farm and its stores, the people leave.
  expect((await alice.request('POST', `/api/buildings/${farm}/collect`, {})).statusCode).toBe(200);
  await adjust({ potatoes: -(await food()) });
  await t.edit((db) =>
    db
      .update(buildings)
      .set({ damagedAt: t.clock.now(), health: 50 })
      .where(eq(buildings.id, farm)),
  );
  await pass(2);
  expect(await people()).toBe(60);
});
