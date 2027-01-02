import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { players } from '@vanguard/db';
import { constructionCost, salvageOf } from '@vanguard/game-engine';
import type { AssetAmounts, RemovalResponse } from '@vanguard/shared';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import {
  addPlayer,
  capitalAt,
  collectorAt,
  GAME_WORLD_KEY,
  importGameWorld,
  mineAt,
  runWorker,
  stopCollections,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Cancelling constructions and taking buildings down (spec 7.8). */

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
  await admin.request('POST', '/api/admin/assets/adjust', {
    playerId: alice.id,
    assets: { wood: 5000, iron: 5000, copper: 5000, gold: 5000 },
    reason: 'setup',
  });
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const remove = (id: string, how: 'cancel' | 'dismantle') =>
  alice.request('POST', `/api/buildings/${id}/${how}`);
const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
const definitionOf = (type: string) => t.ctx.definitions.buildings.get(type)!;
const finish = async () => {
  t.clock.advanceHours(48);
  await runWorker(t, worldId);
};
const gained = (before: AssetAmounts, after: AssetAmounts, id: string) =>
  (after[id] ?? 0) - (before[id] ?? 0);

describe('cancelling a construction', () => {
  it('gives back all that was paid, and frees the ground', async () => {
    await alice.mustBuild(capitalAt(5, 5));
    const before = await alice.balances();
    const { building } = await alice.mustBuild(capitalAt(20, 15));
    const res = await remove(building.id, 'cancel');
    expect(res.statusCode).toBe(200);
    expect(res.json<RemovalResponse>().goods).toEqual(constructionCost(definitionOf('capital'), 1));
    expect(await alice.balances()).toEqual(before);
    expect((await alice.buildings()).buildings).toHaveLength(1);
    // The tile is free, and the price is what it was.
    await alice.mustBuild(capitalAt(20, 15));
  });

  it('is only for what is not finished', async () => {
    const { building } = await alice.mustBuild(mineAt(2, 0));
    expect(code(await remove(building.id, 'dismantle'))).toBe('BUILDING_NOT_READY');
    await finish();
    expect(code(await remove(building.id, 'cancel'))).toBe('ALREADY_BUILT');
  });

  it('is only for the owner', async () => {
    const { building } = await alice.mustBuild(mineAt(2, 0));
    const res = await admin.request('POST', `/api/buildings/${building.id}/cancel`);
    expect(code(res)).toBe('BUILDING_NOT_FOUND');
  });
});

describe('taking a building down', () => {
  it('gives part of the materials, scrap, and what was in it', async () => {
    await stopCollections(t);
    const { building } = await alice.mustBuild(mineAt(2, 0));
    await finish();
    const before = await alice.balances();
    const res = await remove(building.id, 'dismantle');
    expect(res.statusCode).toBe(200);
    const after = await alice.balances();

    const definition = definitionOf('mine');
    const { refund, yields } = salvageOf(
      t.ctx.definitions,
      definition,
      definition.construction.cost,
    );
    const produced = res.json<RemovalResponse>().goods.iron! - (refund.iron ?? 0);
    expect(produced).toBeGreaterThan(0);
    for (const [id, n] of Object.entries(refund)) {
      expect(gained(before, after, id)).toBe(n + (id === 'iron' ? produced : 0));
    }
    for (const [id, { min, max }] of Object.entries(yields)) {
      expect(gained(before, after, id)).toBeGreaterThanOrEqual(min);
      expect(gained(before, after, id)).toBeLessThanOrEqual(max);
    }
    expect((await alice.buildings()).buildings).toHaveLength(0);
    await alice.mustBuild(mineAt(2, 0));
  });

  it('gives no materials for a free one, and earns no other free one', async () => {
    const { building } = await alice.mustBuild(capitalAt(5, 5));
    const before = await alice.balances();
    const res = await remove(building.id, 'dismantle');
    const got = res.json<RemovalResponse>().goods;
    for (const id of Object.keys(definitionOf('capital').construction.cost)) {
      expect(got[id] ?? 0).toBe(0);
    }
    expect(Object.keys(got)).not.toHaveLength(0); // The scrap.
    expect((await alice.buildings()).freeConstructions).not.toContain('capital');
    await alice.mustBuild(capitalAt(5, 5));
    expect((await alice.balances()).wood!).toBeLessThan(before.wood!);
  });

  it('asks for a warehouse to be emptied first', async () => {
    await alice.mustBuild(capitalAt(6, 5));
    const store = await collectorAt(t, alice, 5, 5);
    const res = await alice.request('POST', `/api/buildings/${store}/stock`, {
      direction: 'in',
      goods: { wood: 5 },
    });
    expect(res.statusCode).toBeLessThan(300);
    expect(code(await remove(store, 'dismantle'))).toBe('NOT_EMPTY');
  });
});
