import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assetTransactions, playerResearch, players, productionJobs } from '@vanguard/db';
import type { OwnedBuilding, ResearchResponse, StartResearchResponse } from '@vanguard/shared';
import { verifyLedger } from '../../apps/server/src/assets/verify';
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

/** Research, manufacturing, recruitment and unit transfers (Milestone 4). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let admin: TestPlayer;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY }, { paidProducers: true });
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
  await give(alice, { wood: 9500, iron: 9800, copper: 9900, gold: 9950, crude_oil: 9990 });
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const RICH = { wood: 10_000, iron: 10_000, copper: 10_000, gold: 10_000, crude_oil: 10_000 };
const adjust = (p: TestPlayer, assets: Record<string, number>) =>
  admin.request('POST', '/api/admin/assets/adjust', { playerId: p.id, assets, reason: 'setup' });
async function give(p: TestPlayer, assets: Record<string, number>) {
  expect((await adjust(p, assets)).statusCode).toBe(200);
}
const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
const work = () => runWorker(t, worldId);

/** Places a building and returns its id, without waiting for it. */
const place = async (type: string, x: number, y: number, p = alice) =>
  (await p.mustBuild({ buildingType: type, x, y })).building.id;
const view = async (id: string, p = alice): Promise<OwnedBuilding> =>
  (await p.request('GET', `/api/buildings/${id}`)).json().building;
const make = (id: string, recipeId: string, quantity = 1, p = alice) =>
  p.request('POST', `/api/buildings/${id}/jobs`, { recipeId, quantity });
const collect = (id: string, assets?: Record<string, number>) =>
  alice.request('POST', `/api/buildings/${id}/collect`, assets ? { assets } : {});
const transfer = (from: string, toBuildingId: string, units: Record<string, number>) =>
  alice.request('POST', `/api/buildings/${from}/transfer-units`, { toBuildingId, units });
const research = (researchId: string, p = alice) =>
  p.request('POST', '/api/research/start', { researchId });
const researchState = async () =>
  (await alice.request('GET', '/api/research')).json<ResearchResponse>();

describe('jobs', () => {
  it('takes the inputs at the start and delivers the whole batch at the end', async () => {
    const factory = await place('factory', 5, 5);
    t.clock.advanceHours(4);
    const before = await alice.balances();
    const started = await make(factory, 'fuel', 3);
    expect(started.statusCode).toBe(201);
    expect(started.json().balances.crude_oil).toBe((before.crude_oil ?? 0) - 60);
    expect(started.json().buildings[0].job).toMatchObject({ recipeId: 'fuel', quantity: 3 });

    t.clock.advanceHours(1.4);
    await work();
    expect(await view(factory)).toMatchObject({ contents: {}, job: { outputs: { fuel: 30 } } });
    t.clock.advanceHours(0.1);
    await work();
    expect(await view(factory)).toMatchObject({ contents: { fuel: 30 }, job: null });
    expect((await collect(factory)).json().collected).toEqual({ fuel: 30 });
    expect((await alice.balances()).fuel).toBe(30);
  });

  it('counts a due job as finished before the worker runs, and delivers it only once', async () => {
    const factory = await place('factory', 5, 5);
    t.clock.advanceHours(4);
    await make(factory, 'fuel');
    t.clock.advanceHours(9);
    // Reading shows it finished without writing anything...
    expect(await view(factory)).toMatchObject({ contents: { fuel: 10 }, job: null });
    expect((await t.ctx.db.select().from(productionJobs))[0]?.status).toBe('in_progress');
    // ...and the next command settles it, dated when it was due.
    expect((await make(factory, 'fuel')).statusCode).toBe(201);
    const [delivery] = await t.ctx.db
      .select()
      .from(assetTransactions)
      .where(eq(assetTransactions.transactionType, 'JOB_COMPLETED'));
    expect(delivery?.gameTime.toISOString()).toBe('2030-01-01T04:30:00.000Z');
    await work();
    expect((await view(factory)).contents).toEqual({ fuel: 10 });
  });

  it('runs one job at a time, however many are requested at once', async () => {
    const factory = await place('factory', 5, 5);
    t.clock.advanceHours(4);
    const before = (await alice.balances()).crude_oil ?? 0;
    const results = await Promise.all([1, 2, 3, 4].map(() => make(factory, 'fuel')));
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409, 409]);
    expect(results.map(code).filter(Boolean)).toEqual(Array(3).fill('BUILDING_BUSY'));
    expect((await alice.balances()).crude_oil).toBe(before - 20);
  });

  it('refuses what cannot be made', async () => {
    const factory = await place('factory', 5, 5);
    expect(code(await make(factory, 'fuel'))).toBe('BUILDING_NOT_READY');
    t.clock.advanceHours(4);
    expect(code(await make(factory, 'gunpowder'))).toBe('UNKNOWN_RECIPE');
    expect(code(await make(factory, 'infantry'))).toBe('RECIPE_NOT_AVAILABLE');
    expect(code(await make(factory, 'tank'))).toBe('RESEARCH_REQUIRED');
    expect(code(await make(factory, 'fuel', 101))).toBe('QUANTITY_TOO_LARGE');
    expect((await make(factory, 'fuel', 0)).statusCode).toBe(400);
    expect((await make(factory, 'fuel', 1.5)).statusCode).toBe(400);
    expect((await make(factory, 'fuel', 1, admin)).statusCode).toBe(404);
    await give(alice, { crude_oil: -9990 });
    expect(code(await make(factory, 'fuel'))).toBe('INSUFFICIENT_ASSETS');
    expect(await t.ctx.db.select().from(productionJobs)).toEqual([]);
  });

  it('lets a capital collect goods from factories, but never units', async () => {
    await alice.mustBuild(capitalAt(5, 3));
    const factory = await place('factory', 5, 5);
    const barracks = await place('barracks', 6, 5);
    t.clock.advanceHours(4);
    await make(factory, 'fuel');
    await make(barracks, 'infantry', 2);
    t.clock.advanceHours(2);
    await work();
    expect(await alice.balances()).toMatchObject({ fuel: 10 });
    expect(await alice.balances()).not.toHaveProperty('infantry');
    expect((await view(barracks)).contents).toEqual({ infantry: 2 });

    expect((await collect(barracks)).json().collected).toEqual({});
    expect(code(await collect(barracks, { infantry: 1 }))).toBe('UNITS_NOT_COLLECTABLE');
    const inventory = await alice.request('GET', `/api/buildings/${barracks}/inventory`);
    expect(inventory.json().balances).toEqual({});
  });

  it('hides contents and jobs from other players', async () => {
    const barracks = await place('barracks', 6, 5);
    t.clock.advanceHours(2);
    await make(barracks, 'infantry');
    const seen = await view(barracks, admin);
    expect(seen).not.toHaveProperty('job');
    expect(seen).not.toHaveProperty('contents');
  });
});

describe('a building that works continuously', () => {
  const set = (id: string, recipeId: string | null, p = alice) =>
    p.request('POST', `/api/buildings/${id}/recipe`, { recipeId });
  const oil = async () => (await alice.balances()).crude_oil ?? 0;
  /** Whatever the recipe requires is known already. */
  beforeEach(async () => {
    const researchId = t.ctx.definitions.recipes.get('fuel_efficient')?.requiresResearch;
    if (!researchId) return;
    const at = t.clock.now();
    await t.edit((db) =>
      db.insert(playerResearch).values({
        worldId,
        playerId: alice.id,
        researchId,
        status: 'completed',
        startedAt: at,
        countedFrom: at,
        completedAt: at,
      }),
    );
  });

  it('makes one after another until the inputs run out, and goes on when there are more', async () => {
    const refinery = await place('refinery', 5, 5);
    expect(code(await set(refinery, 'fuel_efficient'))).toBe('BUILDING_NOT_READY');
    t.clock.advanceHours(4);
    await give(alice, { crude_oil: 70 - (await oil()) }); // Three times 20, and a rest.
    const started = await set(refinery, 'fuel_efficient');
    expect(started.statusCode).toBe(200);
    expect(started.json()).toMatchObject({
      balances: { crude_oil: 50 },
      buildings: [{ continuousRecipeId: 'fuel_efficient', job: { quantity: 1 } }],
    });

    // Each delivery comes when it is due, not at the end.
    t.clock.advanceHours(0.5);
    await work();
    expect(await view(refinery)).toMatchObject({ contents: { fuel: 15 }, job: { quantity: 1 } });
    expect(await oil()).toBe(30);
    t.clock.advanceHours(5);
    await work();
    expect(await view(refinery)).toMatchObject({
      contents: { fuel: 45 },
      job: null,
      continuousRecipeId: 'fuel_efficient',
    });
    expect(await oil()).toBe(10);

    // Whatever brings in oil sets it going again.
    await give(alice, { crude_oil: 15 });
    expect(await oil()).toBe(5);
    expect((await view(refinery)).job?.startedAt).toBe(t.clock.now().toISOString());
  });

  it('loses no time when the worker is late, or when a command comes first', async () => {
    const refinery = await place('refinery', 5, 5);
    t.clock.advanceHours(4);
    await set(refinery, 'fuel_efficient');
    t.clock.advanceHours(10.1); // 30 times 20 minutes, and the 31st has begun.
    expect((await collect(refinery)).json().collected).toEqual({ fuel: 450 });
    expect((await view(refinery)).job?.completesAt).toBe('2030-01-01T14:20:00.000Z');
    await work();
    expect((await view(refinery)).contents).toEqual({});
    t.clock.advanceHours(10);
    await work();
    expect((await view(refinery)).contents).toEqual({ fuel: 450 });
  });

  it('finishes what is paid for when it is stopped', async () => {
    const refinery = await place('refinery', 5, 5);
    t.clock.advanceHours(4);
    await set(refinery, 'fuel_efficient');
    const before = await oil();
    expect((await set(refinery, null)).statusCode).toBe(200);
    expect(await view(refinery)).toMatchObject({ continuousRecipeId: null, job: { quantity: 1 } });
    t.clock.advanceHours(5);
    await work();
    expect(await view(refinery)).toMatchObject({ contents: { fuel: 15 }, job: null });
    expect(await oil()).toBe(before);
  });

  it('takes no batches, and others take no fixed recipe', async () => {
    const refinery = await place('refinery', 5, 5);
    const barracks = await place('barracks', 6, 5);
    t.clock.advanceHours(4);
    expect(code(await make(refinery, 'fuel_efficient', 3))).toBe('WORKS_CONTINUOUSLY');
    expect(code(await set(barracks, 'infantry'))).toBe('WORKS_IN_BATCHES');
    expect(code(await set(refinery, 'fuel'))).toBe('RECIPE_NOT_AVAILABLE');
    expect(code(await set(refinery, 'gunpowder'))).toBe('UNKNOWN_RECIPE');
    expect(code(await set(refinery, 'fuel_efficient', admin))).toBe('BUILDING_NOT_FOUND');
  });

  it('can be a factory, which goes on after its batch, and takes batches again when stopped', async () => {
    const factory = await place('factory', 5, 5);
    t.clock.advanceHours(4);
    await make(factory, 'fuel', 2);
    expect((await set(factory, 'fuel')).statusCode).toBe(200);
    expect(await view(factory)).toMatchObject({
      continuousRecipeId: 'fuel',
      job: { quantity: 2 },
    });
    // The batch takes an hour, and each one after that half of it.
    t.clock.advanceHours(2);
    await work();
    expect(await view(factory)).toMatchObject({ contents: { fuel: 40 }, job: { quantity: 1 } });
    expect(code(await make(factory, 'fuel'))).toBe('WORKS_CONTINUOUSLY');
    await set(factory, null);
    t.clock.advanceHours(0.5);
    expect((await make(factory, 'fuel', 3)).statusCode).toBe(201);
    expect(await view(factory)).toMatchObject({ contents: { fuel: 50 }, job: { quantity: 3 } });
  });
});

describe('research', () => {
  it('pays once, takes the time its points need, and completes while the owner is away', async () => {
    await place('university', 5, 5);
    expect(code(await research('improved_mining'))).toBe('NO_UNIVERSITY');
    t.clock.advanceHours(4);
    const before = await alice.balances();
    const res = await research('improved_mining');
    expect(res.statusCode).toBe(201);
    const body = res.json<StartResearchResponse>();
    expect(body.balances).toEqual({
      ...before,
      wood: (before.wood ?? 0) - 50,
      iron: (before.iron ?? 0) - 50,
    });
    expect(body.research.project).toEqual({
      researchId: 'improved_mining',
      startedAt: '2030-01-01T04:00:00.000Z',
      bankedProgress: 0,
      countedFrom: '2030-01-01T04:00:00.000Z',
      completesAt: '2030-01-01T08:00:00.000Z', // 40 points at 10 per hour
    });

    t.clock.advanceHours(30);
    await work();
    expect(await researchState()).toMatchObject({
      project: null,
      completed: [{ researchId: 'improved_mining', completedAt: '2030-01-01T08:00:00.000Z' }],
    });
    expect((await t.ctx.db.select().from(playerResearch))[0]?.status).toBe('completed');
  });

  it('allows one project at a time and respects prerequisites', async () => {
    await place('university', 5, 5);
    t.clock.advanceHours(4);
    expect(code(await research('alchemy'))).toBe('UNKNOWN_RESEARCH');
    expect(code(await research('deep_mining'))).toBe('PREREQUISITE_MISSING');
    const before = (await alice.balances()).wood ?? 0;
    const results = await Promise.all([
      research('improved_mining'),
      research('cavalry_training'),
      research('improved_mining'),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
    expect((await alice.balances()).wood).toBe(before - 50);
    expect(code(await research('advanced_manufacturing'))).toBe('RESEARCH_IN_PROGRESS');

    // Due, but not yet processed: the next project can start straight away.
    t.clock.advanceHours(4);
    const [done] = (await researchState()).completed;
    expect(code(await research(done!.researchId))).toBe('RESEARCH_COMPLETED');
    expect((await research('advanced_manufacturing')).statusCode).toBe(201);
    await work();
    expect((await researchState()).completed).toHaveLength(1);
  });

  it('finishes sooner when another university joins', async () => {
    await place('university', 5, 5);
    t.clock.advanceHours(4);
    await research('advanced_manufacturing'); // 60 points: due at 10:00
    await place('university', 6, 5); // ready at 08:00, when 40 points are done
    expect((await researchState()).project?.completesAt).toBe('2030-01-01T09:00:00.000Z');
    t.clock.advanceHours(5);
    await work();
    const row = async () => (await t.ctx.db.select().from(playerResearch))[0];
    expect((await row())?.completedAt?.toISOString()).toBe('2030-01-01T09:00:00.000Z');
    t.clock.advanceHours(5); // The event for the old completion time changes nothing.
    await work();
    expect((await row())?.completedAt?.toISOString()).toBe('2030-01-01T09:00:00.000Z');
  });

  it('raises mine output from the moment of completion, not before', async () => {
    const { building: mine } = await alice.mustBuild(mineAt(2, 0)); // ready at 02:00
    await place('university', 5, 5);
    t.clock.advanceHours(4);
    await research('improved_mining'); // done at 08:00
    t.clock.advanceHours(6); // 10:00, and the worker has not run at all
    // 6 hours at 10, then 2 hours at 12.5.
    expect((await view(mine.id)).production).toMatchObject({
      ratePerHour: 12.5,
      capacity: 150,
      stored: 85,
      lastProductionAt: '2030-01-01T10:00:00.000Z',
    });
    await work();
    expect((await collect(mine.id)).json().collected).toEqual({ iron: 85 });
  });

  it('is private to each player', async () => {
    const { building: mine } = await admin.mustBuild(mineAt(2, 0));
    await place('university', 5, 5);
    t.clock.advanceHours(4);
    await research('improved_mining');
    t.clock.advanceHours(5);
    expect((await view(mine.id, admin)).production?.ratePerHour).toBe(10);
    expect((await admin.request('GET', '/api/research')).json()).toEqual({
      completed: [],
      project: null,
      universities: [],
    });
  });
});

describe('from research to a tank in a garrison', () => {
  it('completes the whole chain, and only moves units a short way', async () => {
    const factory = await place('factory', 5, 5);
    const near = await place('outpost', 11, 5);
    const far = await place('barracks', 12, 5);
    await place('university', 5, 7);
    t.clock.advanceHours(4);
    for (const [topic, hours] of [
      ['cavalry_training', 4],
      ['motorisation', 6],
      ['advanced_manufacturing', 6],
      ['armoured_warfare', 10],
    ] as const) {
      expect((await research(topic)).statusCode).toBe(201);
      t.clock.advanceHours(hours);
    }
    await make(factory, 'fuel', 2);
    t.clock.advanceHours(1);
    await collect(factory);
    await make(factory, 'engines', 4);
    t.clock.advanceHours(2);
    await collect(factory);
    expect((await make(factory, 'tank', 2)).statusCode).toBe(201);
    expect(code(await transfer(factory, near, { tank: 1 }))).toBe('INSUFFICIENT_ASSETS');
    t.clock.advanceHours(8);

    expect(code(await transfer(factory, far, { tank: 1 }))).toBe('OUT_OF_RANGE');
    expect(code(await transfer(near, far, { tank: 1 }))).toBe('UNITS_GARRISONED');
    expect(code(await transfer(factory, factory, { tank: 1 }))).toBe('NOT_A_GARRISON');
    expect(code(await transfer(factory, near, { fuel: 1 }))).toBe('UNKNOWN_UNIT');
    expect((await transfer(factory, near, {})).statusCode).toBe(400);
    const moved = await transfer(factory, near, { tank: 1 });
    expect(moved.statusCode).toBe(200);
    expect(moved.json().buildings).toHaveLength(2);
    expect((await view(factory)).contents).toEqual({ tank: 1 });
    expect((await view(near)).contents).toEqual({ tank: 1 });

    // The last tank can only be sent once.
    const results = await Promise.all([1, 2].map(() => transfer(factory, near, { tank: 1 })));
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await view(near)).contents).toEqual({ tank: 2 });
    await work();
  });
});

it('administrators can adjust items but not units', async () => {
  expect(await alice.balances()).toEqual(RICH);
  expect((await adjust(alice, { fuel: 5 })).json().balances.fuel).toBe(5);
  expect(code(await adjust(alice, { tank: 1 }))).toBe('UNKNOWN_ASSET');
});
