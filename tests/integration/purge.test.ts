import { afterAll, beforeAll, expect, it } from 'vitest';
import { productionJobs, scheduledEvents } from '@vanguard/db';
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

it('deletes old processed events and finished jobs, and nothing else', async () => {
  await t.reset();
  const worldId = await importGameWorld(t);
  const alice = await addPlayer(t, 'Alice');
  const { building } = await alice.mustBuild(capitalAt(5, 3));
  await t.ctx.db.delete(scheduledEvents);

  const now = t.clock.now().getTime();
  const old = new Date(now - (KEEP_FINISHED_DAYS + 1) * 86_400_000);
  const recent = new Date(now - 60_000);
  const event = (entityId: string, status: 'pending' | 'processed' | 'failed', at: Date) => ({
    worldId,
    eventType: 'MILITARY_UPDATE',
    entityType: 'world',
    entityId,
    dueGameTime: at,
    idempotencyKey: entityId,
    status,
    processedAt: status === 'processed' ? at : null,
    createdAt: old,
  });
  await t.ctx.db
    .insert(scheduledEvents)
    .values([
      event('old-1', 'processed', old),
      event('old-2', 'processed', old),
      event('old-3', 'processed', old),
      event('recent', 'processed', recent),
      event('failed', 'failed', old),
      event('pending', 'pending', old),
    ]);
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
        job('old-running', 'in_progress', old),
        job('recent', 'completed', recent),
      ]),
  );

  // In batches smaller than the work, to go round more than once.
  expect(await purgeFinishedWork(t.ctx, 2)).toEqual({ events: 3, jobs: 2 });

  const events = await t.ctx.db.select().from(scheduledEvents);
  expect(events.map((e) => e.entityId).sort()).toEqual(['failed', 'pending', 'recent']);
  const jobs = await t.ctx.db.select().from(productionJobs);
  expect(jobs.map((j) => j.recipeId).sort()).toEqual(['old-running', 'recent']);
});
