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
import { resumeProduction } from '../buildings/jobs';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { scheduleEvent } from '../scheduler/events';
import { inTurn } from './queue';
import { lockWorld } from './service';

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

export async function withMilitary(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  command: (military: Military) => Promise<void> = async () => undefined,
  /** Game time (ms) that counts as the present, for events that are processed late. */
  until?: number,
): Promise<Military> {
  const { militaryUpdatedAt } = await lockWorld(tx, worldId);
  const now = until ?? (await getGameTime(ctx, tx, worldId));
  const military = await loadMilitary(ctx, tx, worldId, now, militaryUpdatedAt);
  await catchUpWithRepairs(ctx, tx, military);
  await command(military);
  // The command may have changed what is inside a building, or the building itself.
  military.state.buildings = await loadStandingBuildings(ctx, tx, worldId);
  await catchUp(ctx, tx, military, now);
  await tx
    .update(worlds)
    .set({ militaryUpdatedAt: new Date(military.state.now) })
    .where(eq(worlds.id, worldId));
  await setAlarm(tx, military);
  await resumeProduction(ctx, tx, worldId, military.state.now);
  return military;
}

/**
 * Runs a command in its own transaction, when it is its turn in the world and
 * everything overdue has happened.
 */
export async function runInWorld<T>(
  ctx: GameContext,
  worldId: string,
  command: (tx: Transaction, now: number, military: Military) => Promise<T>,
): Promise<T> {
  return inTurn(ctx, async (tx) => {
    const result: { value?: T } = {};
    await withMilitary(ctx, tx, worldId, async (military) => {
      result.value = await command(tx, military.now, military);
    });
    return result.value as T;
  });
}

/** At start-up: makes sure that the simulation goes on, without running ahead of other events. */
export async function resumeMilitary(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
): Promise<void> {
  const { militaryUpdatedAt } = await lockWorld(tx, worldId);
  const now = await getGameTime(ctx, tx, worldId);
  await setAlarm(tx, await loadMilitary(ctx, tx, worldId, now, militaryUpdatedAt));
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
