import { eq } from 'drizzle-orm';
import { gameClockPoints, gameClocks, type DbExecutor, type GameClockRow } from '@vanguard/db';
import {
  adjustClock,
  gameTimeAt,
  gameTimeAtReal,
  realTimeAt,
  type GameClock,
  type Timeline,
} from '@vanguard/game-engine';
import type { ClockState, ClockTimeline, UpdateClockRequest } from '@vanguard/shared';
import { memoryOf, remember } from '../world/memory';
import type { GameContext } from '../context';
import { inTurn, readWorld } from '../world/queue';
import { publishToWorld } from '../realtime/publish';

/**
 * Game clock service (spec 5). Changing it takes a turn like everything
 * else, so a speed change takes effect everywhere at once.
 */

export const toEngineClock = (row: GameClockRow): GameClock => ({
  anchorRealTime: row.anchorRealTime.getTime(),
  anchorGameTime: row.anchorGameTime.getTime(),
  speedMultiplier: row.speedMultiplier,
  paused: row.paused,
});

async function loadClock(db: DbExecutor, worldId: string): Promise<GameClock> {
  const row = memoryOf(db).clocks.get(worldId);
  if (!row) throw new Error(`World ${worldId} has no game clock`);
  return toEngineClock(row);
}

/** Current game time in milliseconds. */
export async function getGameTime(
  ctx: Pick<GameContext, 'wallClock'>,
  db: DbExecutor,
  worldId: string,
  realNow = ctx.wallClock.now().getTime(),
): Promise<number> {
  return gameTimeAt(await loadClock(db, worldId), realNow);
}

async function loadPoints(db: DbExecutor, worldId: string) {
  return memoryOf(db)
    .clockPoints.by('world', worldId)
    .sort((a, b) => a.id - b.id);
}

async function loadHistory(db: DbExecutor, worldId: string) {
  const clock = await loadClock(db, worldId);
  const timeline: Timeline = {
    points: (await loadPoints(db, worldId)).map((p) => ({
      realTime: p.realTime.getTime(),
      gameTime: p.gameTime.getTime(),
    })),
    speedMultiplier: clock.speedMultiplier,
  };
  return { clock, timeline };
}

/** The game time (ms) that a real moment fell on. */
export async function getGameTimeAtReal(
  db: DbExecutor,
  worldId: string,
  realTime: number,
): Promise<number> {
  const { clock, timeline } = await loadHistory(db, worldId);
  return gameTimeAtReal(timeline, clock, realTime);
}

/** The real time (ms) of a moment in game time. */
export async function getRealTimeAt(
  db: DbExecutor,
  worldId: string,
  gameTime: number,
): Promise<number> {
  return realTimeAt((await loadHistory(db, worldId)).timeline, gameTime);
}

const describeClock = (clock: GameClock, realNow: Date): ClockState => ({
  gameTime: new Date(gameTimeAt(clock, realNow.getTime())).toISOString(),
  speedMultiplier: clock.speedMultiplier,
  paused: clock.paused,
  serverRealTime: realNow.toISOString(),
});

export async function getClockState(ctx: GameContext, worldId: string): Promise<ClockState> {
  return readWorld(ctx, async () =>
    describeClock(await loadClock(ctx.db, worldId), ctx.wallClock.now()),
  );
}

export async function getClockTimeline(ctx: GameContext, worldId: string): Promise<ClockTimeline> {
  return readWorld(ctx, async () => ({
    points: (await loadPoints(ctx.db, worldId)).map((p) => ({
      realTime: p.realTime.toISOString(),
      gameTime: p.gameTime.toISOString(),
    })),
    speedMultiplier: (await loadClock(ctx.db, worldId)).speedMultiplier,
  }));
}

/** Changes speed and/or pause without game time jumping (spec 5.1). */
export async function updateClock(
  ctx: GameContext,
  worldId: string,
  change: UpdateClockRequest,
): Promise<ClockState> {
  return inTurn(ctx, async (tx) => {
    const realNow = ctx.wallClock.now();
    const clock = adjustClock(await loadClock(tx, worldId), realNow.getTime(), change);
    await remember(
      tx,
      gameClocks,
      tx
        .update(gameClocks)
        .set({
          anchorRealTime: new Date(clock.anchorRealTime),
          anchorGameTime: new Date(clock.anchorGameTime),
          speedMultiplier: clock.speedMultiplier,
          paused: clock.paused,
          updatedAt: realNow,
        })
        .where(eq(gameClocks.worldId, worldId))
        .returning(),
    );
    await remember(
      tx,
      gameClockPoints,
      tx
        .insert(gameClockPoints)
        .values({
          worldId,
          realTime: new Date(clock.anchorRealTime),
          gameTime: new Date(clock.anchorGameTime),
        })
        .returning(),
    );

    const state = describeClock(clock, realNow);
    await publishToWorld(tx, worldId, 'world.clock.changed', state);
    return state;
  });
}
