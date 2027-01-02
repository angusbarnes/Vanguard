import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { players } from '@vanguard/db';
import { CHUNK_SIZE, type Army } from '@vanguard/shared';
import { importWorldMap } from '../../apps/server/src/world/import';
import { openMap, seenBy } from './helpers/area';
import { addPlayer, GAME_WORLD_KEY, runWorker, type TestPlayer } from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** What clients are told about the world: only what they look at (spec 21.1). */

const COLUMNS = 4;
let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
/** In the middle of the first chunk of each row: Alice's in row 0, Bob's in row 2. */
const home = new Map<TestPlayer, string>();

const middle = (c: number) => (c + 0.5) * CHUNK_SIZE;
const chunk = (x: number, y: number) => ({ chunks: [{ x, y }] });

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.reset();
  home.clear();
  const [width, height] = [COLUMNS * CHUNK_SIZE, 3 * CHUNK_SIZE];
  const terrain = new Array<string>(width * height).fill('grassland');
  const map = { width, height, terrain, deposits: [] };
  worldId = (
    await importWorldMap(t.ctx.db, t.ctx.definitions, {
      key: GAME_WORLD_KEY,
      name: 'Wide',
      map,
      startedAt: t.clock.now(),
    })
  ).worldId;
  t.ctx.memory.forget();
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  for (const [player, row] of [
    [alice, 0],
    [bob, 2],
  ] as const) {
    await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: player.id,
      assets: { wood: 9000, iron: 9000, copper: 9000, gold: 9000 },
      reason: 'setup',
    });
    home.set(player, await build(player, 'barracks', middle(0), middle(row)));
  }
  t.clock.advanceHours(2);
  for (const [player, id] of home) {
    const res = await player.request('POST', `/api/buildings/${id}/jobs`, {
      recipeId: 'infantry',
      quantity: 40,
    });
    expect(res.statusCode).toBe(201);
  }
  t.clock.advanceHours(8);
});

const build = async (player: TestPlayer, buildingType: string, x: number, y: number) =>
  (await player.mustBuild({ buildingType, x, y })).building.id;
const deploy = async (player: TestPlayer, infantry: number): Promise<Army> => {
  const res = await player.request('POST', '/api/armies', {
    from: { type: 'building', id: home.get(player) },
    units: { infantry },
  });
  if (res.statusCode !== 201) throw new Error(res.body);
  return res.json().army;
};
const march = async (player: TestPlayer, army: Army, x: number, y: number) =>
  expect((await player.request('POST', `/api/armies/${army.id}/move`, { x, y })).statusCode).toBe(
    200,
  );

it('tells about the buildings where a client looks, and about nothing else', async () => {
  const map = await openMap(t, bob);
  await map.look(chunk(1, 0));
  expect(map.around().buildings.size).toBe(0);

  const near = await build(alice, 'warehouse', middle(1), middle(0));
  const far = await build(alice, 'warehouse', middle(3), middle(0));
  expect([...map.around().buildings.keys()]).toEqual([near]);
  // Nothing at all was sent about the other one.
  expect(map.news().flatMap((n) => n.buildings.map((b) => b.id))).toEqual([near]);

  await map.look(chunk(3, 0));
  expect([...map.around().buildings.keys()]).toEqual([far]);
  // Of his own he is only told that they changed, wherever they are.
  map.news();
  const own = await build(bob, 'warehouse', middle(2), middle(2));
  expect(map.news()).toMatchObject([
    { buildings: [], own: { buildings: [{ id: own, buildingType: 'warehouse' }] } },
  ]);
  map.close();
});

it('shows an army to those who watch its way, until it goes elsewhere', async () => {
  const map = await openMap(t, bob);
  await map.look(chunk(2, 0));
  const army = await deploy(alice, 5);
  expect(map.around().armies.size).toBe(0);
  await march(alice, army, middle(3), middle(0));
  expect(map.around().armies.get(army.id)).toMatchObject({ size: 5, units: null });
  await march(alice, army, middle(1), middle(0));
  expect(map.around().armies.size).toBe(0);

  // Unless he has selected it.
  await map.look({ ...chunk(2, 0), follow: [army.id] });
  expect(map.around().armies.get(army.id)?.destination.x).toBe(middle(1));
  map.close();
});

it('always warns of armies on their way to an own building', async () => {
  const map = await openMap(t, bob);
  await map.look(chunk(3, 0));
  const army = await deploy(alice, 5);
  await march(alice, army, middle(1), middle(1));
  expect(map.around().armies.size).toBe(0);
  await march(alice, army, middle(0), middle(2) - 6);
  expect(map.around().armies.has(army.id)).toBe(true);

  // A new building counts at once.
  const other = await deploy(alice, 5);
  await march(alice, other, middle(2), middle(0));
  expect(map.around().armies.has(other.id)).toBe(false);
  await build(bob, 'warehouse', middle(2), middle(0) + 5);
  expect(map.around().armies.has(other.id)).toBe(true);
  map.close();
});

it('counts the buildings of others from far away, and shows no armies', async () => {
  const map = await openMap(t, bob);
  await build(alice, 'warehouse', middle(1), middle(0));
  await march(alice, await deploy(alice, 5), middle(3), middle(0));
  await map.look({ far: true });
  const parts = () => [...map.around().settlements.values()].flatMap((b) => b.parts);
  expect(parts()).toHaveLength(2);
  expect(parts().every((p) => p.ownerId === alice.id && p.count === 1)).toBe(true);
  expect(map.around().armies.size).toBe(0);
  expect(map.around().buildings.size).toBe(0);

  map.news();
  await build(alice, 'warehouse', middle(1) + 1, middle(0));
  expect(parts().map((p) => p.count)).toEqual([1, 2]);
  expect(map.news().flatMap((n) => n.settlements?.blocks ?? [])).toHaveLength(1);
  map.close();
});

it('tells everybody whose land it is, but not of every other building', async () => {
  const map = await openMap(t, bob);
  await map.look(chunk(0, 2));
  map.news();
  await build(alice, 'warehouse', middle(2), middle(0));
  expect(map.news()).toEqual([]);
  await build(alice, 'capital', middle(3), middle(0));
  const news = map.news();
  expect(news).toMatchObject([{ buildings: [], territory: { all: false } }]);
  // The capital is in the middle of a chunk, and its land does not reach the next one.
  expect(news[0]!.territory!.zones).toHaveLength(1);
  const owner = map.around().land.ownerAt({ x: middle(3) + 3, y: middle(0) });
  expect(owner).toMatchObject({ id: alice.id, name: 'Alice' });
  map.close();
});

it('says which battles to load again: near ones always, others when they begin and end', async () => {
  const carol = await addPlayer(t, 'Carol');
  const [near, elsewhere] = [await openMap(t, carol), await openMap(t, carol)];
  await near.look(chunk(0, 1));
  await elsewhere.look(chunk(3, 0));
  const [hers, his] = [await deploy(alice, 30), await deploy(bob, 30)];
  await march(alice, hers, middle(0), middle(1));
  await march(bob, his, middle(0), middle(1));
  for (let i = 0; i < 80; i++) {
    t.clock.advanceHours(0.5);
    await runWorker(t, worldId);
  }
  const { battles } = (await carol.request('GET', '/api/battles')).json();
  expect(battles).toHaveLength(1);
  expect(battles[0].completedAt).not.toBeNull();
  const told = (map: typeof near) => map.news().flatMap((n) => n.battles);
  const [often, seldom] = [told(near), told(elsewhere)];
  expect(new Set([...often, ...seldom])).toEqual(new Set([battles[0].id]));
  expect(seldom.length).toBeGreaterThanOrEqual(2);
  expect(often.length).toBeGreaterThan(seldom.length);
  const byId = await carol.request('GET', `/api/battles?ids=${battles[0].id}`);
  expect(byId.json().battles).toEqual(battles);
  near.close();
  elsewhere.close();
});

it('leaves every client with exactly what is there, whatever happens', async () => {
  // The same "random" numbers every time.
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((seed / 2_147_483_648) * n);
  };
  const map = await openMap(t, bob);
  let view = {};
  const armies: [TestPlayer, Army][] = [];
  for (let i = 0; i < 6; i++)
    armies.push([i % 3 === 0 ? bob : alice, await deploy(i % 3 === 0 ? bob : alice, 6)]);
  const place = () =>
    [1 + random(COLUMNS * CHUNK_SIZE - 2), 1 + random(3 * CHUNK_SIZE - 2)] as const;

  for (let step = 0; step < 60; step++) {
    const what = random(4);
    if (what === 0) {
      view = {
        chunks: Array.from({ length: random(4) }, () => ({ x: random(COLUMNS), y: random(3) })),
        far: random(3) === 0,
        follow: random(2) ? [armies[random(armies.length)]![1].id] : [],
      };
      await map.look(view);
    } else if (what === 1) {
      const [x, y] = place();
      await (random(2) ? alice : bob).build({ buildingType: 'warehouse', x, y });
    } else if (what === 2) {
      const [player, army] = armies[random(armies.length)]!;
      const [x, y] = place();
      await player.request('POST', `/api/armies/${army.id}/move`, { x, y });
    } else {
      t.clock.advanceHours(random(5));
      await runWorker(t, worldId);
    }

    const fresh = await openMap(t, bob);
    await fresh.look({ ...view, fresh: true });
    fresh.close();
    const [has, should, all] = [map.around(), fresh.around(), await seenBy(t, bob)];
    expect(has.buildings).toEqual(should.buildings);
    for (const [id, army] of should.armies) expect(has.armies.get(id)).toEqual(army);
    // One that has passed through may still be known, but then as it is.
    for (const [id, army] of has.armies) expect(army).toEqual(all.armies.get(id));
    if ('far' in view && view.far) expect(has.settlements).toEqual(should.settlements);
  }
  map.close();
});
