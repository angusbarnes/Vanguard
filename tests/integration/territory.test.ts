import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { buildings, players } from '@vanguard/db';
import { openMap } from './helpers/area';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Borders as the server keeps them, enforces them and tells clients about them (spec 6.4). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  for (const { id: playerId } of [alice, bob]) {
    await bob.request('POST', '/api/admin/assets/adjust', {
      playerId,
      assets: { wood: 9000, iron: 9000, copper: 9000, gold: 9000 },
      reason: 'setup',
    });
  }
});

/** Builds something and waits until it is finished. */
async function raise(player: TestPlayer, buildingType: string, x: number, y: number) {
  const { building } = await player.mustBuild({ buildingType, x, y });
  t.clock.advanceHours(12);
  await runWorker(t, worldId);
  return building.id;
}
const reachOf = (type: string) =>
  Math.floor(t.ctx.definitions.buildings.get(type)!.territory!.reach);
/** What a player is told who tries to build there; null if it works. */
const refusal = async (player: TestPlayer, x: number, y: number) => {
  const res = await player.build({ buildingType: 'warehouse', x, y });
  return res.statusCode === 201 ? null : (res.json().error.code as string);
};

it('outposts extend the land of a capital, for as long as they work', async () => {
  const map = await openMap(t, bob);
  await map.look({ fresh: true });
  expect(map.around().land.zones.size).toBe(0);

  await alice.mustBuild(capitalAt(2, 10));
  const edge = 2 + reachOf('capital');
  const owner = (x: number) => map.around().land.ownerAt({ x, y: 10 })?.name ?? null;
  // Bob looks at nothing, and hears of it all the same.
  expect([owner(edge), owner(edge + 1)]).toEqual(['Alice', null]);
  // The row has a forest in it, where land ends sooner.
  const at = { x: edge, y: 12 };
  expect(map.around().land.ownerAt({ x: at.x - 1, y: at.y })?.name).toBe('Alice');

  const outpost = await raise(alice, 'outpost', at.x - 1, at.y);
  const won = at.x - 1 + reachOf('outpost');
  const isHers = () => map.around().land.ownerAt({ x: won, y: at.y })?.id === alice.id;
  expect(isHers()).toBe(true);
  expect(await refusal(bob, won, at.y)).toBe('FOREIGN_LAND');

  // Damage stops it, like most buildings. What the server was not told of it finds out by itself.
  await t.edit((db) =>
    db
      .update(buildings)
      .set({ damagedAt: t.clock.now(), health: 1 })
      .where(eq(buildings.id, outpost)),
  );
  await map.look({});
  expect(isHers()).toBe(false);
  expect(await refusal(bob, won, at.y)).toBeNull();
  map.close();
});

it('an outpost without a connection stands, but holds nothing', async () => {
  await alice.mustBuild(capitalAt(2, 10));
  await raise(alice, 'outpost', 24, 10);
  expect(await refusal(bob, 25, 10)).toBeNull();
});

it('land stays with whoever held it first, and is free again after them', async () => {
  const first = (await alice.mustBuild(capitalAt(5, 15))).building.id;
  t.clock.advanceHours(1);
  const between = 5 + reachOf('capital');
  await bob.mustBuild(capitalAt(between + 2, 15));
  expect(await refusal(bob, between, 15)).toBe('FOREIGN_LAND');
  expect(await refusal(alice, between + 1, 15)).toBe('FOREIGN_LAND');

  const map = await openMap(t, alice);
  await map.look({ fresh: true });
  await t.edit((db) =>
    db
      .update(buildings)
      .set({ status: 'destroyed', destroyedAt: t.clock.now(), health: 0 })
      .where(eq(buildings.id, first)),
  );
  map.news();
  await map.look({});
  expect(map.news()).toMatchObject([{ territory: { all: false } }]);
  expect(map.around().land.ownerAt({ x: between, y: 15 })?.name).toBe('Bob');
  // Nothing more to tell.
  await map.look({});
  expect(map.news()).toEqual([]);
  map.close();
});
