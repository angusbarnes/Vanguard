import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  lumbermillAt,
  mineAt,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});

it('gives every player a free capital, mine, lumbermill, farm and storage hut, once', async () => {
  await t.reset();
  await importGameWorld(t);
  const alice = await addPlayer(t, 'Alice');
  const before = await alice.balances();
  expect((await alice.buildings()).freeConstructions).toEqual([
    'capital',
    'mine',
    'lumbermill',
    'farm',
    'storage_hut',
  ]);
  const farm = { buildingType: 'farm', x: 6, y: 3 };
  const hut = { buildingType: 'storage_hut', x: 8, y: 3 };
  for (const request of [capitalAt(5, 3), mineAt(2, 0), lumbermillAt(10, 9), farm, hut]) {
    const { building, balances } = await alice.mustBuild(request);
    expect(building.status).toBe('active');
    expect(balances).toEqual(before);
  }
  expect((await alice.buildings()).freeConstructions).toEqual([]);
  expect((await alice.mustBuild(mineAt(3, 0))).building.status).toBe('under_construction');
});
