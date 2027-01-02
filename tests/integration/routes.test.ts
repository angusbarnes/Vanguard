import { and, eq, lte } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { worldTiles } from '@vanguard/db';
import type { Convoy, ConvoyRouteResponse } from '@vanguard/shared';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Convoys find their way over land (spec 12.8). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let capital: string;
let depot: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
/**
 * Alice has a capital at (2, 10) and a warehouse at (20, 10), with water down
 * column 14 between them. It is there from the start: terrain is read only once.
 */
async function setUp(water: 'with a way round' | 'right across') {
  await t.reset();
  worldId = await importGameWorld(t);
  const inWorld = eq(worldTiles.worldId, worldId);
  const tiles = await t.ctx.db.select({ y: worldTiles.y }).from(worldTiles).where(inWorld);
  const bottom = Math.max(...tiles.map((tile) => tile.y));
  const to = water === 'right across' ? bottom : 12;
  await t.ctx.db
    .update(worldTiles)
    .set({ terrainId: 'water' })
    .where(and(inWorld, eq(worldTiles.x, 14), lte(worldTiles.y, to)));
  alice = await addPlayer(t, 'Alice');
  await alice.balances();
  capital = (await alice.mustBuild(capitalAt(2, 10))).building.id;
  depot = (await alice.mustBuild({ buildingType: 'warehouse', x: 20, y: 10 })).building.id;
  t.clock.advanceHours(2);
}

const preview = async (): Promise<ConvoyRouteResponse> =>
  (
    await alice.request('GET', `/api/convoys/route?fromBuildingId=${capital}&toBuildingId=${depot}`)
  ).json();
const send = async (): Promise<Convoy> =>
  (
    await alice.request('POST', '/api/convoys', {
      fromBuildingId: capital,
      toBuildingId: depot,
      goods: { wood: 10 },
    })
  ).json().convoy;
const own = async (): Promise<Convoy[]> =>
  (await alice.request('GET', '/api/convoys')).json().convoys;

it('goes round water, and says beforehand how far that is', async () => {
  await setUp('with a way round');
  const route = await preview();
  expect(route.reaches).toBe(true);
  expect(route.distance).toBeGreaterThan(18);

  const convoy = await send();
  expect(convoy.stranded).toBe(false);
  expect(convoy.via).toEqual(route.points.slice(1, -1));
  // The turns are saved with it.
  expect((await own())[0]!.via).toEqual(convoy.via);
  t.clock.advanceHours(24);
  await runWorker(t, worldId);
  expect(await own()).toEqual([]);
});

it('stops as close as it can get where there is no way, and then turns back', async () => {
  await setUp('right across');
  expect(await preview()).toMatchObject({ reaches: false });

  const convoy = await send();
  expect(convoy).toMatchObject({ stranded: true, destination: { x: 13.5, y: 10.5 } });

  // It waits there, and then goes back to where it came from.
  t.clock.advanceHours(8);
  await runWorker(t, worldId);
  expect(await own()).toMatchObject([
    { id: convoy.id, stranded: false, toBuildingId: capital, size: 10 },
  ]);
  t.clock.advanceHours(24);
  await runWorker(t, worldId);
  expect(await own()).toEqual([]);
});

it('tells how far armies would have to march', async () => {
  await setUp('right across');
  const response = await alice.request('GET', '/api/armies/routes?x=20.5&y=10.5&onLand=true');
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ routes: [] });
});
