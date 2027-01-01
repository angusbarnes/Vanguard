import { asc, eq } from 'drizzle-orm';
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
import type { GameContext } from '../context';
import { inTurn } from '../world/queue';
import { publishToWorld } from '../realtime/publish';

/**
 * Game clock service (spec 5). The clock row is read inside each command's
 * transaction rather than cached, so a speed change takes effect everywhere
 * at once.
 */

const toEngineClock = (row: GameClockRow): GameClock => ({
  anchorRealTime: row.anchorRealTime.getTime(),
  anchorGameTime: row.anchorGameTime.getTime(),
  speedMultiplier: row.speedMultiplier,
  paused: row.paused,
});

async function loadClock(db: DbExecutor, worldId: string): Promise<GameClock> {
  const [row] = await db.select().from(gameClocks).where(eq(gameClocks.worldId, worldId));
  if (!row) throw new Error(`World ${worldId} has no game clock`);
  return toEngineClock(row);
}

/** Current game time in milliseconds. */
export async function getGameTime(
  ctx: Pick<GameContext, 'wallClock'>,
  db: DbExecutor,
  worldId: string,
): Promise<number> {
  return gameTimeAt(await loadClock(db, worldId), ctx.wallClock.now().getTime());
}

async function loadPoints(db: DbExecutor, worldId: string) {
  return db
    .select({ realTime: gameClockPoints.realTime, gameTime: gameClockPoints.gameTime })
    .from(gameClockPoints)
    .where(eq(gameClockPoints.worldId, worldId))
    .orderBy(asc(gameClockPoints.id));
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
  return describeClock(await loadClock(ctx.db, worldId), ctx.wallClock.now());
}

export async function getClockTimeline(ctx: GameContext, worldId: string): Promise<ClockTimeline> {
  const points = await loadPoints(ctx.db, worldId);
  return {
    points: points.map((p) => ({
      realTime: p.realTime.toISOString(),
      gameTime: p.gameTime.toISOString(),
    })),
    speedMultiplier: (await loadClock(ctx.db, worldId)).speedMultiplier,
  };
}

/** Changes speed and/or pause without game time jumping (spec 5.1). */
export async function updateClock(
  ctx: GameContext,
  worldId: string,
  change: UpdateClockRequest,
): Promise<ClockState> {
  return inTurn(ctx, async (tx) => {
    const [row] = await tx
      .select()
      .from(gameClocks)
      .where(eq(gameClocks.worldId, worldId))
      .for('update');
    if (!row) throw new Error(`World ${worldId} has no game clock`);

    const realNow = ctx.wallClock.now();
    const clock = adjustClock(toEngineClock(row), realNow.getTime(), change);
    await tx
      .update(gameClocks)
      .set({
        anchorRealTime: new Date(clock.anchorRealTime),
        anchorGameTime: new Date(clock.anchorGameTime),
        speedMultiplier: clock.speedMultiplier,
        paused: clock.paused,
        updatedAt: realNow,
      })
      .where(eq(gameClocks.worldId, worldId));
    await tx.insert(gameClockPoints).values({
      worldId,
      realTime: new Date(clock.anchorRealTime),
      gameTime: new Date(clock.anchorGameTime),
    });

    const state = describeClock(clock, realNow);
    await publishToWorld(tx, worldId, 'world.clock.changed', state);
    return state;
  });
}
