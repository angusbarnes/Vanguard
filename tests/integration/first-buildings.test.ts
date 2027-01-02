import { constructionCost } from '@vanguard/game-engine';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildings } from '@vanguard/db';
import {
  addPlayer,
  capitalAt,
  give,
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

it('replaces a free capital only once the player has none left', async () => {
  await t.reset();
  const worldId = await importGameWorld(t);
  const alice = await addPlayer(t, 'Alice');
  const first = (await alice.mustBuild(capitalAt(5, 3))).building;
  const capital = t.ctx.definitions.buildings.get('capital')!;
  await give(t, worldId, alice, constructionCost(capital, 1));
  const second = (await alice.mustBuild(capitalAt(20, 15))).building; // Paid for.
  /** As a siege leaves it, without fighting one here. */
  const wipeOut = (id: string) =>
    t.edit((db) =>
      db
        .update(buildings)
        .set({ status: 'destroyed', health: 0, destroyedAt: t.clock.now() })
        .where(and(eq(buildings.id, id), eq(buildings.ownerPlayerId, alice.id))),
    );
  const freeCapital = async () => (await alice.buildings()).freeConstructions.includes('capital');

  await wipeOut(first.id);
  expect(await freeCapital()).toBe(false);
  await wipeOut(second.id);
  expect(await freeCapital()).toBe(true);
});
