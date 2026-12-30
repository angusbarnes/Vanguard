import { eq } from 'drizzle-orm';
import { armies, type Transaction, type WorldRow } from '@vanguard/db';
import {
  changeCourse,
  distanceBetween,
  isMoving,
  marchLeg,
  positionAt,
  pursue,
  sendToBuilding,
  standingAt,
  strikeDamage,
  type ArmyState,
  type BuildingState,
  type MapPoint,
} from '@vanguard/game-engine';
import type {
  Army,
  JoinBattleRequest,
  MoveArmyRequest,
  StationArmyResponse,
} from '@vanguard/shared';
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
    requireWayOut(ctx, military, army, destination);
    if (distanceBetween(positionAt(army.leg, now), destination) < MIN_DISTANCE) {
      throw new AppError(409, 'ALREADY_THERE', `${nameOf(military, army)} is already there.`);
    }
    changeCourse(simulation, state, army, now, {
      leg: marchLeg(simulation, state, army, { x, y }, now),
    });
  });
}

/** To leave a battle, an army has to go outside its circle. */
function requireWayOut(
  ctx: GameContext,
  { state }: Military,
  army: ArmyState,
  destination: MapPoint,
): void {
  const battle = army.battleId && state.battles.get(army.battleId);
  if (!battle) return;
  const { engagementRadius } = ctx.definitions.config.battle;
  if (distanceBetween(battle.location, destination) <= engagementRadius + MIN_DISTANCE) {
    throw new AppError(
      409,
      'INSIDE_BATTLE',
      `To retreat, go more than ${engagementRadius} tiles away from the battle.`,
    );
  }
}

/** Sends an army into one of the player's garrisons. In a battle, that is a retreat. */
export async function stationArmy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  buildingId: string,
): Promise<StationArmyResponse> {
  return ctx.db.transaction(async (tx) => {
    const military = await withMilitary(ctx, tx, world.id, async (m) => {
      const army = ownArmy(m, playerId, armyId);
      const building = m.state.buildings.get(buildingId);
      if (building?.ownerId !== playerId) {
        throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
      }
      requireGarrison(ctx, building, m.now);
      requireWayOut(ctx, m, army, building.position);
      sendToBuilding(m.simulation, m.state, army, { buildingId, order: 'station' }, m.now);
    });
    // It may have been next to the building, and be inside already.
    return { army: military.state.armies.has(armyId) ? ownView(military, armyId) : null };
  });
}

/** Whether units can live in a building of the player now. */
export function requireGarrison(
  ctx: GameContext,
  building: Pick<BuildingState, 'type' | 'activeFrom'>,
  now: number,
): void {
  if (building.activeFrom > now) {
    throw new AppError(409, 'BUILDING_NOT_READY', 'This building is still under construction.');
  }
  if (!ctx.definitions.buildings.get(building.type)?.garrison) {
    throw new AppError(409, 'NOT_A_GARRISON', 'Units cannot be stationed in this building.');
  }
}

/** Sends an army to destroy another player's building. */
export async function attackBuilding(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  buildingId: string,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    const { simulation, state, now } = military;
    refuseInBattle(military, army);
    const building = state.buildings.get(buildingId);
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'That building is gone.');
    if (building.ownerId === playerId) {
      throw new AppError(409, 'OWN_BUILDING', 'Choose a building of another player.');
    }
    if (strikeDamage(ctx.definitions, army.units) === 0) {
      throw new AppError(
        409,
        'ARMY_TOO_WEAK',
        `${nameOf(military, army)} is too weak to damage a building.`,
      );
    }
    sendToBuilding(simulation, state, army, { buildingId, order: 'attack' }, now);
  });
}

/** Makes an army stand where it is, or stop attacking a building. In a battle, it fights again. */
export async function stopArmy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    const { simulation, state, now } = military;
    if (!isMoving(army.leg, now) && !army.target) {
      throw new AppError(409, 'ARMY_NOT_MOVING', `${nameOf(military, army)} has nothing to stop.`);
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
      leg: marchLeg(simulation, state, army, battle.location, now),
      joining: { battleId, side },
    });
  });
}

/**
 * Handler for ARMY_ARRIVAL. The army is there already, by the clock; this only
 * tells its owner. An event left over from an order that was replaced or
 * stopped no longer matches the arrival time, and does nothing. An army that has
 * something to do where it arrives has messages of its own.
 */
export async function announceArrival(
  _ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const [army] = await loadArmies(tx, eq(armies.id, event.entityId));
  if (!army || army.targetBuildingId || army.arrivalAt.getTime() !== event.dueGameTime) return;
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
