import { eq } from 'drizzle-orm';
import { armies, type Transaction, type WorldRow } from '@vanguard/db';
import {
  armySpeed,
  changeCourse,
  distanceBetween,
  isMoving,
  positionAt,
  pursue,
  standingAt,
  travelTime,
  type ArmyState,
  type MapPoint,
  type MovementLeg,
} from '@vanguard/game-engine';
import type { Army, JoinBattleRequest, MoveArmyRequest } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { withMilitary, type Military } from '../battles/military';
import { battleNotFound } from '../battles/service';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import type { DueEvent } from '../scheduler/handlers';
import { armyName, loadArmies, toArmy, withUnits } from './records';

/**
 * Army queries and orders (spec 12.4, 12.6, 15). An order stores one straight
 * leg; nothing is written while an army travels, because its position follows
 * from the leg and the game clock.
 */

/** Shorter journeys than this (in tiles) are not worth an order. */
const MIN_DISTANCE = 0.01;

/** Every army in the world. Composition is included for the player's own only. */
export async function listArmies(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<Army[]> {
  const records = await loadArmies(ctx.db, eq(armies.worldId, world.id));
  return (await withUnits(ctx.db, records)).map(({ army, units }) =>
    toArmy(army, units, army.ownerPlayerId === playerId),
  );
}

/**
 * Sends an army somewhere. A moving army turns around where it is at that
 * moment; an army in a battle retreats.
 */
export async function moveArmy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  destination: MoveArmyRequest,
): Promise<Army> {
  const { x, y } = destination;
  if (x < 0 || y < 0 || x > world.width || y > world.height) {
    throw new AppError(400, 'OUTSIDE_WORLD', 'That is outside the world.');
  }
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    const { simulation, state, now } = military;
    const battle = army.battleId && state.battles.get(army.battleId);
    if (battle) {
      const { engagementRadius } = ctx.definitions.config.battle;
      if (distanceBetween(battle.location, destination) <= engagementRadius + MIN_DISTANCE) {
        throw new AppError(
          409,
          'INSIDE_BATTLE',
          `To retreat, go more than ${engagementRadius} tiles away from the battle.`,
        );
      }
    }
    if (distanceBetween(positionAt(army.leg, now), destination) < MIN_DISTANCE) {
      throw new AppError(409, 'ALREADY_THERE', `${nameOf(military, army)} is already there.`);
    }
    changeCourse(simulation, state, army, now, { leg: legTo(military, army, { x, y }) });
  });
}

/** Makes a moving army stand where it is. In a battle, it fights again. */
export async function stopArmy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    const { simulation, state, now } = military;
    if (!isMoving(army.leg, now)) {
      throw new AppError(409, 'ARMY_NOT_MOVING', `${nameOf(military, army)} is not moving.`);
    }
    changeCourse(simulation, state, army, now, {
      leg: standingAt(positionAt(army.leg, now), now),
    });
  });
}

/** Sends an army after another player's army. It follows until they meet. */
export async function pursueArmy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  targetArmyId: string,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    const { simulation, state, now } = military;
    refuseInBattle(military, army);
    const target = state.armies.get(targetArmyId);
    if (!target) throw new AppError(404, 'TARGET_NOT_FOUND', 'That army no longer exists.');
    if (target.ownerId === playerId) {
      throw new AppError(409, 'OWN_ARMY', 'Choose an army of another player.');
    }
    pursue(simulation, state, army, target, now);
  });
}

/** Sends an army to a battle, to fight on the chosen side when it gets there. */
export async function joinBattle(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  battleId: string,
  { armyId, side }: JoinBattleRequest,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    const { simulation, state, now } = military;
    refuseInBattle(military, army);
    const battle = state.battles.get(battleId);
    if (!battle || battle.completedAt !== null) throw battleNotFound();
    const kin = battle.participants.find((p) => p.ownerId === playerId);
    if (kin && kin.side !== side) {
      throw new AppError(409, 'OTHER_SIDE', 'You are fighting on the other side of this battle.');
    }
    changeCourse(simulation, state, army, now, {
      leg: legTo(military, army, battle.location),
      joining: { battleId, side },
    });
  });
}

/**
 * Handler for ARMY_ARRIVAL. The army is there already, by the clock; this only
 * tells its owner. An event left over from an order that was replaced or
 * stopped no longer matches the arrival time, and does nothing.
 */
export async function announceArrival(
  _ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const [army] = await loadArmies(tx, eq(armies.id, event.entityId));
  if (!army || army.arrivalAt.getTime() !== event.dueGameTime) return;
  const at = `(${Math.floor(army.destinationX)}, ${Math.floor(army.destinationY)})`;
  await publishToPlayer(tx, army.ownerPlayerId, 'player.notification', {
    message: `${armyName(army)} arrived at ${at}.`,
  });
}

async function giveOrder(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  order: (military: Military, army: ArmyState) => void,
): Promise<Army> {
  return ctx.db.transaction(async (tx) => {
    const military = await withMilitary(ctx, tx, world.id, async (m) => {
      order(m, ownArmy(m, playerId, armyId));
    });
    return ownView(military, armyId);
  });
}

export function ownArmy({ state }: Military, playerId: string, armyId: string): ArmyState {
  const army = state.armies.get(armyId);
  if (army?.ownerId !== playerId) {
    throw new AppError(404, 'ARMY_NOT_FOUND', 'You have no such army.');
  }
  return army;
}

export function refuseInBattle(military: Military, army: ArmyState): void {
  if (army.battleId) {
    throw new AppError(409, 'ARMY_IN_BATTLE', `${nameOf(military, army)} is in a battle.`);
  }
}

export function nameOf({ records }: Military, army: ArmyState): string {
  const record = records.get(army.id);
  return record ? armyName(record) : 'The army';
}

/** The army as its owner sees it after a command. */
export function ownView({ state, records }: Military, armyId: string): Army {
  const army = state.armies.get(armyId);
  const record = records.get(armyId);
  if (!army || !record) throw new Error(`Army ${armyId} could not be read back`);
  return toArmy(record, army.units, true);
}

function legTo({ simulation, state, now }: Military, army: ArmyState, to: MapPoint): MovementLeg {
  const start = positionAt(army.leg, now);
  const speed = armySpeed(
    simulation.registry,
    army.units,
    state.research.get(army.ownerId) ?? [],
    now,
  );
  if (speed <= 0) throw new Error(`Army ${army.id} cannot move`);
  return {
    start,
    destination: to,
    departureAt: now,
    arrivalAt: now + travelTime(distanceBetween(start, to), speed),
  };
}
