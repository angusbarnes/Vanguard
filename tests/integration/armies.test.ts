import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { assetTransactions, armies, players } from '@vanguard/db';
import { positionAt } from '@vanguard/game-engine';
import type { Army, UnitHolder } from '@vanguard/shared';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import * as publish from '../../apps/server/src/realtime/publish';
import { armiesFor, openMap } from './helpers/area';
import {
  addPlayer,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Forming, changing and moving armies (Milestone 5). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
let barracks: UnitHolder;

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
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  const res = await bob.request('POST', '/api/admin/assets/adjust', {
    playerId: alice.id,
    assets: { wood: 9000, iron: 9000, copper: 9000, gold: 9000 },
    reason: 'setup',
  });
  expect(res.statusCode).toBe(200);
  barracks = await garrison('barracks', 5, 5);
  t.clock.advanceHours(2);
  await recruit(20);
});
afterEach(async () => {
  vi.restoreAllMocks();
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const HOUR = 3_600_000;
const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
const work = () => runWorker(t, worldId);
const garrison = async (buildingType: string, x: number, y: number): Promise<UnitHolder> => ({
  type: 'building',
  id: (await alice.mustBuild({ buildingType, x, y })).building.id,
});
/** Recruits infantry at the barracks and waits, without running the worker. */
async function recruit(quantity: number) {
  const res = await alice.request('POST', `/api/buildings/${barracks.id}/jobs`, {
    recipeId: 'infantry',
    quantity,
  });
  expect(res.statusCode).toBe(201);
  t.clock.advanceHours(quantity / 6);
}
const inside = async (holder: UnitHolder) =>
  (await alice.request('GET', `/api/buildings/${holder.id}`)).json().building.contents;

const create = (from: UnitHolder, units: Record<string, number>, p = alice) =>
  p.request('POST', '/api/armies', { from, units });
const mustCreate = async (from: UnitHolder, infantry: number): Promise<Army> => {
  const res = await create(from, { infantry });
  if (res.statusCode !== 201) throw new Error(`No army: ${res.body}`);
  return res.json().army;
};
const transfer = (from: UnitHolder, to: UnitHolder, infantry: number, p = alice) =>
  p.request('POST', '/api/armies/transfer', { from, to, units: { infantry } });
const move = (army: Army, x: number, y: number, p = alice) =>
  p.request('POST', `/api/armies/${army.id}/move`, { x, y });
const stop = (army: Army) => alice.request('POST', `/api/armies/${army.id}/stop`);
const list = (p = alice): Promise<Army[]> => armiesFor(t, p);
const ref = (army: Army): UnitHolder => ({ type: 'army', id: army.id });
const whereIs = (army: Army) =>
  positionAt(
    {
      start: army.start,
      destination: army.destination,
      departureAt: Date.parse(army.departureAt),
      arrivalAt: Date.parse(army.arrivalAt),
    },
    t.clock.now().getTime(),
  );
const travelHours = (army: Army) =>
  (Date.parse(army.arrivalAt) - Date.parse(army.departureAt)) / HOUR;

describe('the whole journey', () => {
  it('deploys, marches, changes direction and is stationed elsewhere', async () => {
    const outpost = await garrison('outpost', 25, 5);
    t.clock.advanceHours(1);

    const army = await mustCreate(barracks, 15);
    expect(army).toMatchObject({
      size: 15,
      units: { infantry: 15 },
      start: { x: 5.5, y: 5.5 },
      ownerName: 'Alice',
      ownerColour: 1,
    });
    expect(army.name).toMatch(/ Squad$/);
    expect(await inside(barracks)).toEqual({ infantry: 5 });

    const sent = (await move(army, 5.5, 15.5)).json().army as Army;
    // 10 tiles at 8 × 1 / (1 + 0.05 ln 16) tiles per hour.
    expect(travelHours(sent)).toBeCloseTo((10 * (1 + 0.05 * Math.log(16))) / 8, 5);
    t.clock.advanceHours(travelHours(sent) / 2);
    const turned = (await move(army, 25.5, 5.5)).json().army as Army;
    expect(turned.start.x).toBeCloseTo(5.5, 5);
    expect(turned.start.y).toBeCloseTo(10.5, 3);

    // Too early, and then too far, to go inside.
    expect(code(await transfer(ref(army), outpost, 15))).toBe('ARMY_MOVING');
    t.clock.advanceHours(travelHours(turned));
    expect(code(await transfer(ref(army), barracks, 15))).toBe('OUT_OF_RANGE');
    // It has arrived by the clock, although the worker has not run.
    expect((await transfer(ref(army), outpost, 15)).statusCode).toBe(200);
    expect(await inside(outpost)).toEqual({ infantry: 15 });
    expect(await list()).toEqual([]);
    expect((await t.ctx.db.select().from(armies))[0]?.status).toBe('disbanded');
    await work();
    expect(code(await move(army, 1, 1))).toBe('ARMY_NOT_FOUND');
  });

  it('notifies the owner of the real arrival only', async () => {
    const notify = vi.spyOn(publish, 'publishToPlayer');
    const arrivals = () =>
      notify.mock.calls.filter(
        ([, , event, payload]) =>
          event === 'player.notification' && JSON.stringify(payload).includes('arrived'),
      ).length;
    const army = await mustCreate(barracks, 5);
    await move(army, 10.5, 5.5);
    const later = (await move(army, 20.5, 5.5)).json().army as Army;
    t.clock.advanceHours(1); // The first order would have arrived by now.
    await work();
    expect(arrivals()).toBe(0);
    t.clock.advanceHours(travelHours(later));
    await work();
    expect(arrivals()).toBe(1);
    await work();
    expect(arrivals()).toBe(1);

    // A stopped army never arrives.
    await move(army, 5.5, 5.5);
    t.clock.advanceHours(0.5);
    const halted = (await stop(army)).json().army as Army;
    expect(halted.start).toEqual(halted.destination);
    expect(halted.destination.x).toBeLessThan(20.5);
    expect(halted.destination.x).toBeGreaterThan(5.5);
    expect(code(await stop(army))).toBe('ARMY_NOT_MOVING');
    t.clock.advanceHours(9);
    await work();
    expect(arrivals()).toBe(1);
    expect(whereIs((await list())[0]!)).toEqual(halted.destination);
  });

  it('is faster with Military Logistics, from the next order', async () => {
    const army = await mustCreate(barracks, 5);
    const slow = (await move(army, 15.5, 5.5)).json().army as Army;
    t.clock.advanceHours(travelHours(slow));
    await alice.mustBuild({ buildingType: 'university', x: 7, y: 7 });
    t.clock.advanceHours(4);
    await alice.request('POST', '/api/research/start', { researchId: 'military_logistics' });
    t.clock.advanceHours(6); // Due, but not processed.
    const fast = (await move(army, 5.5, 5.5)).json().army as Army;
    expect(travelHours(slow) / travelHours(fast)).toBeCloseTo(1.2, 4);
  });
});

describe('changing armies', () => {
  it('splits, merges and reinforces without losing a soldier', async () => {
    const first = await mustCreate(barracks, 12);
    const second = await mustCreate(ref(first), 4);
    expect(code(await create(ref(first), { infantry: 8 }))).toBe('ARMY_WOULD_BE_EMPTY');
    expect((await transfer(barracks, ref(second), 3)).statusCode).toBe(200);
    const sizes = async () =>
      Object.fromEntries((await list()).map((a) => [a.id, a.units?.infantry]));
    expect(await sizes()).toEqual({ [first.id]: 8, [second.id]: 7 });
    expect(await inside(barracks)).toEqual({ infantry: 5 });

    expect((await transfer(ref(second), ref(first), 7)).statusCode).toBe(200);
    expect(await sizes()).toEqual({ [first.id]: 15 });
  });

  it('refuses what makes no sense', async () => {
    const factory = await garrison('factory', 6, 5);
    const near = await garrison('outpost', 5, 6);
    expect(code(await create(near, { infantry: 1 }))).toBe('BUILDING_NOT_READY');
    t.clock.advanceHours(4);
    expect(code(await create(factory, { infantry: 1 }))).toBe('NOT_A_GARRISON');
    expect(code(await create(near, { infantry: 1 }))).toBe('INSUFFICIENT_ASSETS');
    expect(code(await create(barracks, { infantry: 21 }))).toBe('INSUFFICIENT_ASSETS');
    expect(code(await create(barracks, { iron: 1 }))).toBe('UNKNOWN_UNIT');
    expect((await create(barracks, {})).statusCode).toBe(400);
    expect((await transfer(barracks, near, 1)).statusCode).toBe(400);

    const army = await mustCreate(barracks, 2);
    expect((await transfer(ref(army), ref(army), 1)).statusCode).toBe(400);
    expect(code(await move(army, 31, 5))).toBe('OUTSIDE_WORLD');
    expect(code(await move(army, -0.1, 5))).toBe('OUTSIDE_WORLD');
    expect(code(await move(army, 5.5, 5.5))).toBe('ALREADY_THERE');
    // The outpost next door is within reach.
    expect((await transfer(ref(army), near, 1)).statusCode).toBe(200);
  });

  it('never sends the same soldiers twice, nor exceeds the limit', async () => {
    const twice = await Promise.all([1, 2, 3].map(() => create(barracks, { infantry: 15 })));
    expect(twice.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
    expect(await inside(barracks)).toEqual({ infantry: 5 });

    await recruit(25);
    for (let i = 0; i < 18; i++) await mustCreate(barracks, 1);
    const last = await Promise.all([1, 2, 3].map(() => create(barracks, { infantry: 1 })));
    expect(last.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
    expect(last.map(code).filter(Boolean)).toEqual(Array(2).fill('ARMY_LIMIT_REACHED'));
    expect(await list()).toHaveLength(20);
  });

  it('survives simultaneous merges in opposite directions', async () => {
    const a = await mustCreate(barracks, 10);
    const b = await mustCreate(barracks, 10);
    const results = await Promise.all([
      transfer(ref(a), ref(b), 10),
      transfer(ref(b), ref(a), 10),
      transfer(ref(a), barracks, 3),
    ]);
    expect(results.every((r) => r.statusCode < 500)).toBe(true);
    const total =
      (await list()).reduce((n, army) => n + army.size, 0) +
      ((await inside(barracks)).infantry ?? 0);
    expect(total).toBe(20);
  });
});

describe('the name of an army', () => {
  const rename = (army: Army, name: string, p = alice) =>
    p.request('POST', `/api/armies/${army.id}/name`, { name });
  const nameOf = async (army: Army) => (await list()).find((a) => a.id === army.id)?.name;

  it('follows its size when units are moved', async () => {
    const army = await mustCreate(barracks, 7);
    const [, identity] = /^(.+) Squad$/.exec(army.name)!;
    await transfer(barracks, ref(army), 13);
    expect(await nameOf(army)).toBe(`${identity} Platoon`);
    const split = await mustCreate(ref(army), 17);
    expect(split.name).toMatch(/ Platoon$/);
    expect(await nameOf(army)).toBe(`${identity} Team`);
    await transfer(ref(split), ref(army), 17);
    expect(await nameOf(army)).toBe(`${identity} Platoon`);
  });

  it('can be chosen by the owner, at any time, and everybody sees it', async () => {
    const army = await mustCreate(barracks, 7);
    await move(army, 20.5, 5.5);
    const named = await rename(army, '  The   Angry Squad ');
    expect(named.json().army).toMatchObject({ name: 'The Angry Squad', size: 7 });
    expect((await list(bob))[0]?.name).toBe('The Angry Squad');
    // The order it had goes on.
    expect((await list())[0]?.destination).toEqual({ x: 20.5, y: 5.5 });
    await stop(army);
    await move(army, 5.5, 5.5);
    t.clock.advanceHours(1);
    await transfer(barracks, ref(army), 13);
    expect(await nameOf(army)).toBe('The Angry Platoon');

    await rename(army, 'Old Friends');
    await transfer(ref(army), barracks, 18);
    expect(await nameOf(army)).toBe('Old Friends');
    // Empty means a new random one.
    expect((await rename(army, ' ')).json().army.name).toMatch(/ Team$/);
  });

  it('cannot be chosen by others, nor be endless', async () => {
    const army = await mustCreate(barracks, 7);
    expect(code(await rename(army, 'Mine', bob))).toBe('ARMY_NOT_FOUND');
    expect((await rename(army, 'x'.repeat(33))).statusCode).toBe(400);
    expect((await rename(army, 'two\nlines')).statusCode).toBe(400);
  });
});

describe('other players', () => {
  it('see where an army is and how large, but not what it is made of', async () => {
    const map = await openMap(t, bob);
    await map.lookEverywhere();
    const army = await mustCreate(barracks, 7);
    await move(army, 20.5, 5.5);
    const [seen] = await list(bob);
    expect(seen).toMatchObject({ size: 7, units: null, destination: { x: 20.5, y: 5.5 } });
    expect((await bob.request('GET', '/api/armies')).json().armies).toEqual([]);
    const told = map.news().flatMap((n) => n.armies);
    expect(told.length).toBeGreaterThan(1);
    for (const a of told) expect(a).toMatchObject({ id: army.id, units: null, supplies: null });
    map.close();
  });

  it('cannot give it orders or take its units', async () => {
    const army = await mustCreate(barracks, 7);
    expect(code(await move(army, 1, 1, bob))).toBe('ARMY_NOT_FOUND');
    expect(code(await create(ref(army), { infantry: 1 }, bob))).toBe('ARMY_NOT_FOUND');
    expect(code(await create(barracks, { infantry: 1 }, bob))).toBe('BUILDING_NOT_FOUND');
    expect(code(await transfer(ref(army), barracks, 1, bob))).toMatch(/NOT_FOUND/);
  });
});

it('records army movements of units in the ledger', async () => {
  const army = await mustCreate(barracks, 5);
  await transfer(ref(army), barracks, 5);
  const rows = await t.ctx.db.select().from(assetTransactions);
  expect(rows.filter((r) => r.referenceId === army.id).map((r) => r.description)).toEqual([
    `Moved 5 × Infantry from Barracks at (5, 5) to ${army.name}`,
    `Moved 5 × Infantry from ${army.name} to Barracks at (5, 5)`,
  ]);
});
