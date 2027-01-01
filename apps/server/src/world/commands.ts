import { eq } from 'drizzle-orm';
import { worlds, type Transaction } from '@vanguard/db';
import { nextMilitaryMoment } from '@vanguard/game-engine';
import {
  catchUp,
  catchUpWithRepairs,
  loadMilitary,
  loadStandingBuildings,
  type Military,
} from '../battles/military';
import { nextRepairEnd } from '../buildings/damage';
import { resumeProduction } from '../buildings/jobs';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { scheduleEvent } from '../scheduler/events';
import { remember } from './memory';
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
  await setAlarm(tx, military);
  await resumeProduction(ctx, tx, worldId, military.state.now);
}

/**
 * Runs a command of a player or an admin, when it is its turn in the world and
 * everything overdue has happened. What was overdue gets a transaction of its
 * own: it has happened, even if the command is then refused.
 */
export function commandWorld(
  ctx: GameContext,
  worldId: string,
  command: (tx: Transaction, military: Military) => Promise<void>,
): Promise<Military> {
  return ctx.queue.run(async () => {
    await ctx.memory.load(ctx.db);
    const now = await getGameTime(ctx, ctx.db, worldId);
    let military = await loadMilitary(ctx, ctx.db, worldId, now);
    if (await isBehind(ctx, military)) {
      await changeWorld(ctx, (tx) => withMilitary(ctx, tx, worldId, undefined, now));
      military = await loadMilitary(ctx, ctx.db, worldId, now);
    }
    await changeWorld(ctx, (tx) => advanceWith(ctx, tx, military, (m) => command(tx, m)));
    return military;
  });
}

async function isBehind(
  ctx: GameContext,
  { simulation, state, worldId, now }: Military,
): Promise<boolean> {
  const moments = [
    nextMilitaryMoment(simulation, state),
    await nextRepairEnd(ctx.db, worldId),
    ...[...state.convoys.values()].map((c) => c.leg.arrivalAt),
  ];
  return moments.some((at) => at !== null && at <= now);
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

/** At start-up: makes sure that the simulation goes on, without running ahead of other events. */
export async function resumeMilitary(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
): Promise<void> {
  const now = await getGameTime(ctx, tx, worldId);
  await setAlarm(tx, await loadMilitary(ctx, tx, worldId, now));
}

async function setAlarm(tx: Transaction, { simulation, state, worldId }: Military): Promise<void> {
  const next = nextMilitaryMoment(simulation, state);
  if (next !== null) {
    // Only an alarm clock: what happens then is decided by the state.
    await scheduleEvent(tx, {
      worldId,
      type: 'MILITARY_UPDATE',
      entityType: 'world',
      entityId: worldId,
      due: { gameTime: next },
    });
  }
}
