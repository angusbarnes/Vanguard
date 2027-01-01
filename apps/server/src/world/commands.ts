import { eq } from 'drizzle-orm';
import { worlds, type Transaction } from '@vanguard/db';
import {
  catchUp,
  catchUpWithRepairs,
  loadMilitary,
  loadStandingBuildings,
  nextMoment,
  type Military,
} from '../battles/military';
import { resumeProduction } from '../buildings/jobs';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { finishOverdue } from '../scheduler/processor';
import { memoryOf, remember } from './memory';
import { changeWorld } from './queue';

/**
 * Runs commands in the world (spec 4.3).
 *
 * `withMilitary` is the only way to change an army or a battle. It brings the
 * simulation up to the present, runs the command, and lets the simulation
 * react to it. A command therefore never sees a situation in which something
 * overdue has not happened yet, however late the server is.
 *
 * Commands about buildings and research go through it as well, because armies
 * can change what those commands depend on.
 */

/** Within a transaction that exists already: for events. */
export async function withMilitary(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  command: (military: Military) => Promise<void> = async () => undefined,
  /** Game time (ms) that counts as the present, for events that are processed late. */
  until?: number,
): Promise<Military> {
  const now = until ?? (await getGameTime(ctx, tx, worldId));
  const military = await loadMilitary(ctx, tx, worldId, now);
  await advanceWith(ctx, tx, military, command);
  return military;
}

async function advanceWith(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  command: (military: Military) => Promise<void>,
): Promise<void> {
  const { worldId, now } = military;
  await catchUpWithRepairs(ctx, tx, military);
  await command(military);
  // The command may have changed what is inside a building, or the building itself.
  military.state.buildings = await loadStandingBuildings(ctx, tx, worldId);
  await catchUp(ctx, tx, military, now);
  await remember(
    tx,
    worlds,
    tx
      .update(worlds)
      .set({ militaryUpdatedAt: new Date(military.state.now) })
      .where(eq(worlds.id, worldId))
      .returning(),
  );
  memoryOf(tx).militaryMoments.set(worldId, nextMoment(military));
  await resumeProduction(ctx, tx, worldId, military.state.now);
}

/**
 * Runs a command of a player or an admin, when it is its turn in the world and
 * everything overdue has happened (spec 19.2). What was overdue has happened
 * even if the command is then refused.
 */
export function commandWorld(
  ctx: GameContext,
  worldId: string,
  command: (tx: Transaction, military: Military) => Promise<void>,
): Promise<Military> {
  return ctx.queue.run(async () => {
    const realNow = ctx.wallClock.now().getTime();
    await finishOverdue(ctx, worldId, realNow);
    // The same moment, so that nothing can fall due in between.
    const now = await getGameTime(ctx, ctx.db, worldId, realNow);
    const military = await loadMilitary(ctx, ctx.db, worldId, now);
    await changeWorld(ctx, (tx) => advanceWith(ctx, tx, military, (m) => command(tx, m)));
    return military;
  });
}

/** Like `commandWorld`, for commands that give an answer. */
export async function runInWorld<T>(
  ctx: GameContext,
  worldId: string,
  command: (tx: Transaction, now: number, military: Military) => Promise<T>,
): Promise<T> {
  const result: { value?: T } = {};
  await commandWorld(ctx, worldId, async (tx, military) => {
    result.value = await command(tx, military.now, military);
  });
  return result.value as T;
}
