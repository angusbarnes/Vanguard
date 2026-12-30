import { and, eq } from 'drizzle-orm';
import { armies, type Transaction, type WorldRow } from '@vanguard/db';
import {
  armySpeed,
  distanceBetween,
  isMoving,
  standingAt,
  travelTime,
  type MovementLeg,
} from '@vanguard/game-engine';
import type { Army, MoveArmyRequest } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { knownCompletions, loadResearch } from '../research/service';
import { scheduleEvent } from '../scheduler/events';
import type { DueEvent } from '../scheduler/handlers';
import {
  armyName,
  armyPosition,
  legColumns,
  legOf,
  loadArmies,
  toArmy,
  withUnits,
  type ArmyRecord,
} from './records';
import { armyNotFound } from './units';

/**
 * Army queries and orders (spec 12.4, 12.6). An order stores one straight leg;
 * nothing is written while an army travels, because its position follows from
 * the leg and the game clock.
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

/** Sends an army somewhere. A moving army turns around where it is at that moment. */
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
  return ctx.db.transaction(async (tx) => {
    const { army, now } = await lockArmy(ctx, tx, world, playerId, armyId);
    const start = armyPosition(army, now);
    const distance = distanceBetween(start, destination);
    if (distance < MIN_DISTANCE) {
      throw new AppError(409, 'ALREADY_THERE', `${armyName(army)} is already there.`);
    }
    const [current] = await withUnits(tx, [army]);
    const research = await loadResearch(ctx.definitions, tx, world.id, [playerId]);
    const speed = armySpeed(
      ctx.definitions,
      current?.units ?? {},
      knownCompletions(research.get(playerId)),
      now,
    );
    if (speed <= 0) throw new Error(`Army ${army.id} cannot move`);
    const arrivalAt = now + travelTime(distance, speed);
    const moved = await saveLeg(tx, world, army, {
      start,
      destination: { x, y },
      departureAt: now,
      arrivalAt,
    });
    await scheduleEvent(tx, {
      worldId: world.id,
      type: 'ARMY_ARRIVAL',
      entityType: 'army',
      entityId: army.id,
      dueGameTime: arrivalAt,
    });
    return moved;
  });
}

/** Makes a moving army stand where it is. */
export async function stopArmy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
): Promise<Army> {
  return ctx.db.transaction(async (tx) => {
    const { army, now } = await lockArmy(ctx, tx, world, playerId, armyId);
    if (!isMoving(legOf(army), now)) {
      throw new AppError(409, 'ARMY_NOT_MOVING', `${armyName(army)} is not moving.`);
    }
    return saveLeg(tx, world, army, standingAt(armyPosition(army, now), now));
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

async function lockArmy(
  ctx: GameContext,
  tx: Transaction,
  world: WorldRow,
  playerId: string,
  armyId: string,
): Promise<{ army: ArmyRecord; now: number }> {
  const [army] = await loadArmies(
    tx,
    and(eq(armies.id, armyId), eq(armies.worldId, world.id), eq(armies.ownerPlayerId, playerId)),
    { lock: true },
  );
  if (!army) throw armyNotFound();
  return { army, now: await getGameTime(ctx, tx, world.id) };
}

async function saveLeg(
  tx: Transaction,
  world: WorldRow,
  army: ArmyRecord,
  leg: MovementLeg,
): Promise<Army> {
  const columns = legColumns(leg);
  await tx.update(armies).set(columns).where(eq(armies.id, army.id));
  const [found] = await withUnits(tx, [{ ...army, ...columns }]);
  if (!found) throw new Error('Army could not be read back');
  await publishToWorld(tx, world.id, 'world.army.changed', toArmy(found.army, found.units, false));
  return toArmy(found.army, found.units, true);
}
