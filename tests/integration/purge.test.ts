import { afterAll, beforeAll, expect, it } from 'vitest';
import { productionJobs } from '@vanguard/db';
import { KEEP_FINISHED_DAYS, purgeFinishedWork } from '../../apps/server/src/workers/purge';
import { addPlayer, capitalAt, GAME_WORLD_KEY, importGameWorld } from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});

it('deletes old finished jobs, and nothing else', async () => {
  await t.reset();
  await importGameWorld(t);
  const alice = await addPlayer(t, 'Alice');
  const { building } = await alice.mustBuild(capitalAt(5, 3));

  const now = t.clock.now().getTime();
  const old = new Date(now - (KEEP_FINISHED_DAYS + 1) * 86_400_000);
  const recent = new Date(now - 60_000);
  const job = (recipeId: string, status: 'in_progress' | 'completed' | 'lost', at: Date) => ({
    buildingId: building.id,
    recipeId,
    quantity: 1,
    outputs: {},
    status,
    startedAt: at,
    completesAt: at,
    createdAt: at,
  });
  await t.edit((db) =>
    db
      .insert(productionJobs)
      .values([
        job('old-completed', 'completed', old),
        job('old-lost', 'lost', old),
        job('old-lost-2', 'lost', old),
        job('old-running', 'in_progress', old),
        job('recent', 'completed', recent),
      ]),
  );

  // In batches smaller than the work, to go round more than once.
  expect(await purgeFinishedWork(t.ctx, 2)).toBe(3);

  const jobs = await t.ctx.db.select().from(productionJobs);
  expect(jobs.map((j) => j.recipeId).sort()).toEqual(['old-running', 'recent']);
});
