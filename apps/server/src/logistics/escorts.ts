import type { ConvoyScheduleRow, Transaction } from '@vanguard/db';
import {
  changeCourse,
  distanceBetween,
  isMoving,
  marchLeg,
  positionAt,
  type ArmyState,
} from '@vanguard/game-engine';
import { AppError } from '../api/errors';
import type { Military } from '../battles/military';
import type { BuildingRecord } from '../buildings/records';
import { memoryOf } from '../world/memory';
import { centreOf } from './convoys';

/** Armies that go along with convoys (spec 8.10, 8.15). */

const ROUNDING = 1e-6;

/** Whether an army has nothing to do where it is. */
const isIdle = (army: ArmyState, now: number): boolean =>
  army.battleId === null &&
  army.escorting === null &&
  army.pursuing === null &&
  army.joining === null &&
  army.target === null &&
  army.bombard === null &&
  army.convoy === null &&
  !isMoving(army.leg, now);

const isAt = (
  { simulation, now }: Military,
  army: ArmyState,
  store: BuildingRecord,
  at = now,
): boolean =>
  distanceBetween(positionAt(army.leg, at), centreOf(store)) <=
  simulation.registry.config.army.interactionRange + ROUNDING;

/** An army of the player that can leave with a convoy from a store now. */
export function requireEscort(
  military: Military,
  playerId: string,
  armyId: string,
  store: BuildingRecord,
): ArmyState {
  const army = military.state.armies.get(armyId);
  if (army?.ownerId !== playerId) {
    throw new AppError(404, 'ARMY_NOT_FOUND', 'You have no such army.');
  }
  if (!isIdle(army, military.now) || !isAt(military, army, store)) {
    throw new AppError(
      409,
      'ESCORT_NOT_READY',
      'An escort has to stand next to the store that the convoy leaves from.',
    );
  }
  return army;
}

/**
 * The escort of a schedule, if it is ready to leave. If it stands around somewhere
 * else, it is called back.
 */
export function readyEscort(
  tx: Transaction,
  military: Military,
  schedule: ConvoyScheduleRow,
  store: BuildingRecord,
): ArmyState | null {
  const army = military.state.armies.get(schedule.escortArmyId ?? '');
  if (!army) return null;
  if (isIdle(army, military.state.now) && isAt(military, army, store, military.state.now)) {
    return army;
  }
  recallEscort(tx, military, schedule);
  return null;
}

/** Sends the escort of a schedule back to where its convoys leave, unless it is busy. */
export function recallEscort(
  tx: Transaction,
  military: Military,
  { escortArmyId, fromBuildingId }: ConvoyScheduleRow,
): void {
  const { simulation, state } = military;
  const army = state.armies.get(escortArmyId ?? '');
  const store = memoryOf(tx).buildings.get(fromBuildingId);
  if (!army || !store) return;
  const { now } = state;
  if (!isIdle(army, now) || isAt(military, army, store, now)) return;
  changeCourse(simulation, state, army, now, {
    leg: marchLeg(simulation, state, army, centreOf(store), now),
  });
}
