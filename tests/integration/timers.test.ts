import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildings, playerAbsences, productionJobs, worlds } from '@vanguard/db';
import { HOUR_MS } from '@vanguard/game-engine';
import { setPresence } from '../../apps/server/src/realtime/presence';
import { MAX_ATTEMPTS, TimerDesk } from '../../apps/server/src/scheduler/desk';
import { timerHandlers, type TimerHandlers } from '../../apps/server/src/scheduler/handlers';
import { finishOverdue, processDueTimers } from '../../apps/server/src/scheduler/processor';
import { findDueTimer, type TimerType } from '../../apps/server/src/scheduler/timers';
import { readWorld } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  collectorAt,
  GAME_WORLD_KEY,
  importGameWorld,
  mineAt,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** What the world waits for is read from the world itself (spec 19.2). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;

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
});

const nextDue = () =>
  readWorld(t.ctx, () => findDueTimer(t.ctx, t.ctx.db, worldId, t.clock.now().getTime()));

/** Handlers that write down what they do. */
function recorded(log: string[]): TimerHandlers {
  return Object.fromEntries(
    Object.entries(timerHandlers).map(([type, handler]) => [
      type,
      {
        ...handler,
        handle: (...args: Parameters<typeof handler.handle>) => {
          log.push(`${type} ${new Date(args[2].dueGameTime).toISOString()}`);
          return handler.handle(...args);
        },
      },
    ]),
  ) as TimerHandlers;
}

it('does everything once, however many work at it', async () => {
  await alice.mustBuild(capitalAt(5, 3));
  const hut = await collectorAt(t, alice, 2, 2);
  await alice.mustBuild(mineAt(2, 0));
  t.clock.advanceHours(10);
  await Promise.all([runWorker(t, worldId), runWorker(t, worldId), runWorker(t, worldId)]);
  expect((await alice.balances()).iron).toBe(180 + 4);
  const stored = (await alice.buildings()).buildings.find((b) => b.id === hut)?.contents;
  expect(stored).toEqual({ iron: 80 });
  expect(await runWorker(t, worldId)).toBe(0);
  expect(await nextDue()).toBeNull();
});

it('goes by time, and at the same moment collects last', async () => {
  await alice.mustBuild(capitalAt(5, 3));
  await alice.mustBuild(mineAt(2, 0)); // 2 game hours
  t.clock.advanceHours(3);
  const log: string[] = [];
  await processDueTimers(t.ctx, worldId, { handlers: recorded(log) });
  const times = log.map((line) => line.split(' ')[1]!);
  expect(times).toEqual([...times].sort());
  const built = log.findIndex((line) => line.startsWith('BUILDING'));
  expect(log[built + 1]).toBe(
    log[built]!.replace('BUILDING_CONSTRUCTION_COMPLETE', 'AUTO_COLLECTION'),
  );
});

it('follows what the world says now, with nothing to reschedule', async () => {
  const { building } = await alice.mustBuild(mineAt(2, 0));
  const sooner = new Date(t.clock.now().getTime() + 60_000);
  await t.edit((db) =>
    db
      .update(buildings)
      .set({ constructionCompletesAt: sooner })
      .where(eq(buildings.id, building.id)),
  );
  t.clock.advanceHours(0.1);
  expect(await nextDue()).toMatchObject({
    type: 'BUILDING_CONSTRUCTION_COMPLETE',
    entityId: building.id,
    gameTime: sooner.getTime(),
  });
});

it('does not wait for a job in a damaged building', async () => {
  const { building } = await alice.mustBuild(mineAt(2, 0));
  t.clock.advanceHours(2);
  await runWorker(t, worldId);
  const now = t.clock.now().getTime();
  const [recipe] = [...t.ctx.definitions.recipes.keys()];
  await t.edit(async (db) => {
    await db
      .update(buildings)
      .set({ damagedAt: new Date(now), health: 1 })
      .where(eq(buildings.id, building.id));
    await db.insert(productionJobs).values({
      buildingId: building.id,
      recipeId: recipe!,
      quantity: 1,
      outputs: {},
      startedAt: new Date(now),
      completesAt: new Date(now + 60_000),
      createdAt: new Date(now),
    });
  });
  t.clock.advanceHours(0.5);
  expect(await nextDue()).toBeNull();
});

it('collects once for a player who stays away, and not after they came back', async () => {
  const patience = t.ctx.definitions.config.offlineCollectionHours;
  const bob = await addPlayer(t, 'Bob');
  await setPresence(t.ctx, worldId, alice.id, false);
  await setPresence(t.ctx, worldId, bob.id, false);
  t.clock.advanceHours(patience / 2);
  await setPresence(t.ctx, worldId, bob.id, true);
  t.clock.advanceHours(patience / 2);
  const log: string[] = [];
  const handlers = recorded(log);
  await processDueTimers(t.ctx, worldId, { handlers });
  t.clock.advanceHours(patience);
  await processDueTimers(t.ctx, worldId, { handlers });
  expect(log.filter((line) => line.startsWith('OFFLINE_COLLECTION'))).toHaveLength(1);
  const rows = await t.ctx.db.select().from(playerAbsences);
  expect(rows.map((r) => [r.playerId, r.finalCollectionDone])).toEqual([[alice.id, true]]);
});

describe('a timer that fails', () => {
  const failing = (type: TimerType): TimerHandlers => ({
    ...timerHandlers,
    [type]: {
      ...timerHandlers[type],
      handle: async (...args: Parameters<(typeof timerHandlers)[TimerType]['handle']>) => {
        await timerHandlers[type].handle(...args);
        throw new Error('crash after writing');
      },
    },
  });
  const tryOften = async (handlers: TimerHandlers) => {
    const retries: boolean[] = [];
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      const onFailure = (_: unknown, __: unknown, willRetry: boolean) => retries.push(willRetry);
      await processDueTimers(t.ctx, worldId, { handlers, onFailure });
      t.clock.advanceHours(0.05);
    }
    return retries;
  };
  const gaveUp = [...Array<boolean>(MAX_ATTEMPTS - 1).fill(true), false];

  it('is taken back, tried again and then set aside, without stopping the rest', async () => {
    await alice.mustBuild(mineAt(2, 0));
    t.clock.advanceHours(2);
    expect(await tryOften(failing('BUILDING_CONSTRUCTION_COMPLETE'))).toEqual(gaveUp);
    expect((await t.ctx.db.select().from(buildings))[0]?.status).toBe('under_construction');
    const [world] = await t.ctx.db.select().from(worlds);
    expect(world!.nextCollectionAt!.getTime()).toBeGreaterThan(t.clock.now().getTime());

    // A server that starts again knows nothing of it, and tries once more.
    t.ctx.timers = Object.assign(new TimerDesk(), { onFailure: t.ctx.timers.onFailure });
    await runWorker(t, worldId);
    expect((await t.ctx.db.select().from(buildings))[0]?.status).toBe('active');
  });

  it('goes on with the next occurrence if it repeats', async () => {
    const due = async () => (await t.ctx.db.select().from(worlds))[0]!.nextCollectionAt!.getTime();
    const before = await due();
    t.clock.advanceHours((before - t.clock.now().getTime()) / HOUR_MS);
    expect(await tryOften(failing('AUTO_COLLECTION'))).toEqual(gaveUp);
    expect(await due()).toBe(before + HOUR_MS);
  });

  it('counts as failed if it is still due afterwards', async () => {
    await alice.mustBuild(mineAt(2, 0));
    t.clock.advanceHours(2);
    const handlers = {
      ...timerHandlers,
      BUILDING_CONSTRUCTION_COMPLETE: { handle: async () => {} },
    };
    const errors: unknown[] = [];
    await processDueTimers(t.ctx, worldId, { handlers, onFailure: (e) => errors.push(e) });
    expect(errors.map(String)).toEqual(['Error: The timer is still due']);
  });
});

describe('catching up', () => {
  it('comes before a command, all of it', async () => {
    await alice.mustBuild(capitalAt(5, 3));
    await alice.mustBuild(mineAt(2, 0));
    t.clock.advanceHours(10);
    await alice.mustBuild(mineAt(25, 0));
    expect(await runWorker(t, worldId)).toBe(0);
  });

  it('refuses a command when it takes too long, but gets on with it', async () => {
    t.clock.advanceHours(5);
    const now = t.clock.now().getTime();
    const impatient = () =>
      t.ctx.queue.run(() => finishOverdue(t.ctx, worldId, now, { patienceMs: -1 }));
    for (let i = 0; i < 5; i++) {
      await expect(impatient()).rejects.toMatchObject({ code: 'WORLD_CATCHING_UP' });
    }
    await impatient();
  });

  it('tells players how far it is, and when it is done', async () => {
    const heard: unknown[] = [];
    const stop = t.ctx.live.subscribe(({ event, payload }) => {
      if (event === 'world.catchup.changed') heard.push(payload);
    });
    t.clock.advanceHours(30);
    await processDueTimers(t.ctx, worldId, { patienceMs: -1, maxTimers: 10 });
    expect(t.ctx.timers.catchingUp).not.toBeNull();
    await processDueTimers(t.ctx, worldId);
    stop();
    expect(heard[0]).toMatchObject({ state: { until: t.clock.now().toISOString() } });
    expect(heard.at(-1)).toEqual({ state: null });
    expect(t.ctx.timers.catchingUp).toBeNull();
  });
});
