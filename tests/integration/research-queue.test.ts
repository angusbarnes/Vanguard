import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { players } from '@vanguard/db';
import { constructionCost } from '@vanguard/game-engine';
import type { ResearchResponse } from '@vanguard/shared';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Queued research (spec 11.1), and buildings that get dearer (spec 7.2). */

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
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const give = async (assets: Record<string, number>) =>
  expect(
    (
      await admin.request('POST', '/api/admin/assets/adjust', {
        playerId: alice.id,
        assets,
        reason: 'setup',
      })
    ).statusCode,
  ).toBe(200);
const order = (researchId: string) => alice.request('POST', '/api/research/start', { researchId });
const state = async () => (await alice.request('GET', '/api/research')).json<ResearchResponse>();
const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
const plentiful = { wood: 9000, iron: 9000, copper: 9000, gold: 9000, crude_oil: 9000 };

describe('research queue', () => {
  /** Projects that need nothing first, and one that needs the first of them. */
  const pick = () => {
    const all = [...t.ctx.definitions.research.values()];
    const free = all.filter((r) => r.prerequisites.length === 0);
    const first = free.find((r) =>
      all.some((n) => n.prerequisites.length === 1 && n.prerequisites[0] === r.id),
    )!;
    const next = all.find((n) => n.prerequisites.length === 1 && n.prerequisites[0] === first.id)!;
    return { first, next, others: free.filter((r) => r.id !== first.id) };
  };

  beforeEach(async () => {
    await give(plentiful);
    await alice.mustBuild({ buildingType: 'university', x: 5, y: 5 });
    t.clock.advanceHours(24);
    await runWorker(t, worldId);
  });

  it('lines projects up behind the one in progress, paid for at once', async () => {
    const { first, next, others } = pick();
    expect((await order(first.id)).statusCode).toBe(201);
    const before = await alice.balances();
    expect((await order(next.id)).statusCode).toBe(201);
    const after = await alice.balances();
    for (const [id, n] of Object.entries(next.cost)) expect(after[id]).toBe(before[id]! - n);
    expect((await order(others[0]!.id)).statusCode).toBe(201);
    expect((await state()).project?.researchId).toBe(first.id);
    expect((await state()).queue.map((q) => q.researchId)).toEqual([next.id, others[0]!.id]);
    expect(code(await order(others[1]!.id))).toBe('RESEARCH_QUEUE_FULL');
    expect(code(await order(next.id))).toBe('RESEARCH_IN_PROGRESS');
  });

  it('does not queue what still lacks something that nothing ahead of it brings', async () => {
    const { next, others } = pick();
    await order(others[0]!.id);
    expect(code(await order(next.id))).toBe('PREREQUISITE_MISSING');
  });

  it('takes them one after another from the moment each is finished', async () => {
    const { first, next } = pick();
    await order(first.id);
    await order(next.id);
    const planned = await state();
    const doneAt = (iso: string | null | undefined) => Date.parse(iso!);
    const firstDone = doneAt(planned.project!.completesAt);
    const nextDone = doneAt(planned.queue[0]!.completesAt);
    expect(nextDone).toBeGreaterThan(firstDone);

    // Nobody looks until both are long done.
    t.clock.advanceHours(1000);
    await runWorker(t, worldId);
    const end = await state();
    expect(end.project).toBeNull();
    expect(end.queue).toEqual([]);
    expect(end.completed.map((c) => [c.researchId, doneAt(c.completedAt)])).toEqual([
      [first.id, firstDone],
      [next.id, nextDone],
    ]);
  });
});

describe('a building that gets dearer', () => {
  it('costs its multiplier for each one the player has', async () => {
    const capital = t.ctx.definitions.buildings.get('capital')!;
    expect(capital.construction.costMultiplier).toBeGreaterThan(1);
    await give(plentiful);
    await alice.mustBuild(capitalAt(5, 5)); // The free one.
    const before = await alice.balances();
    await alice.mustBuild(capitalAt(20, 15));
    const after = await alice.balances();
    for (const [id, n] of Object.entries(constructionCost(capital, 1))) {
      expect(before[id]! - after[id]!).toBe(n);
    }
  });
});
