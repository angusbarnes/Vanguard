import { type Transaction, type WorldRow, type DbExecutor } from '@vanguard/db';
import type { z } from 'zod';
import {
  changeCourse,
  cutWithin,
  distanceBetween,
  escortConvoy,
  gunReach,
  isMoving,
  marchLeg,
  orderBombardment,
  positionAt,
  pursue,
  pursueConvoy,
  routeLength,
  sendToBuilding,
  standingAt,
  strikeDamage,
  wonBeside,
  type ArmyState,
  type BuildingState,
  type MapPoint,
} from '@vanguard/game-engine';
import type {
  Army,
  ArmyRouteResponse,
  armyRouteQuerySchema,
  ArmyStance,
  BombardmentTarget,
  JoinBattleRequest,
  MoveArmyRequest,
  StationArmyResponse,
} from '@vanguard/shared';
import { AppError } from '../api/errors';
import type { Military } from '../battles/military';
import { commandWorld } from '../world/commands';
import { battleNotFound } from '../battles/service';
import type { GameContext } from '../context';
import { memoryOf } from '../world/memory';
import { readWorld } from '../world/queue';
import { publishToPlayer } from '../realtime/publish';
import { getGameTime } from '../clock/service';
import { knownCompletions, loadResearch } from '../research/service';
import { legOf, loadArmies, toArmy, withHoldings } from './records';

/**
 * Army queries and orders (spec 12.4, 12.6, 15). An order stores one straight
 * leg; nothing is written while an army travels, because its position follows
 * from the leg and the game clock.
 */

/** Shorter journeys than this (in tiles) are not worth an order. */
const MIN_DISTANCE = 0.01;

/** The player's own armies. Those of others are shown by the area that a client looks at (spec 21.1). */
export async function listArmies(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<Army[]> {
  return readWorld(ctx, async () => {
    const records = (await loadArmies(ctx.db, { worldId: world.id })).filter(
      (a) => a.ownerPlayerId === playerId,
    );
    const research = await loadResearch(ctx.definitions, ctx.db, world.id, [playerId]);
    const now = await getGameTime(ctx, ctx.db, world.id);
    const view = {
      definitions: ctx.definitions,
      research: knownCompletions(research.get(playerId)),
      now,
    };
    return (await withHoldings(ctx.definitions, ctx.db, records)).map(({ army, ...holdings }) =>
      toArmy(army, holdings, view),
    );
  });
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
  return giveOrder(ctx, world, playerId, armyId, async (military, army, tx) => {
    const { simulation, state, now } = military;
    requireWayOut(ctx, military, army, destination);
    if (distanceBetween(positionAt(army.leg, now), destination) < MIN_DISTANCE) {
      throw new AppError(409, 'ALREADY_THERE', `${nameOf(military, army)} is already there.`);
    }
    const leg = marchLeg(simulation, state, army, { x, y }, now, true);
    const short = distanceBetween(leg.destination, destination) >= MIN_DISTANCE;
    if (short && !isMoving(leg, now)) {
      throw new AppError(
        409,
        'NO_WAY',
        `There is no way over land there. ${nameOf(military, army)} is as close as it can get.`,
      );
    }
    // A retreat that ends in the battle it leaves is none.
    requireWayOut(ctx, military, army, leg.destination);
    changeCourse(simulation, state, army, now, { leg });
    if (short) {
      await publishToPlayer(tx, playerId, 'player.notification', {
        message: `There is no way over land there. ${nameOf(military, army)} goes as far as it can.`,
      });
    }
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
  const military = await commandWorld(ctx, world.id, async (tx, m) => {
    const army = ownArmy(m, playerId, armyId);
    const building = m.state.buildings.get(buildingId);
    if (building?.ownerId !== playerId) {
      throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    }
    requireGarrison(ctx, building, m.now);
    const leg = marchLeg(m.simulation, m.state, army, building.position, m.now);
    requireWayOut(ctx, m, army, leg.destination);
    sendToBuilding(m.simulation, m.state, army, { buildingId, order: 'station' }, m.now);
  });
  // It may have been next to the building, and be inside already.
  return { army: military.state.armies.has(armyId) ? ownView(military, armyId) : null };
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
    const fortified = ctx.definitions.buildings.get(building.type)?.fortified === true;
    if (strikeDamage(ctx.definitions, army.units, fortified) === 0) {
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
    if (!isMoving(army.leg, now) && !army.target && !army.bombard && !army.escorting) {
      throw new AppError(409, 'ARMY_NOT_MOVING', `${nameOf(military, army)} has nothing to stop.`);
    }
    changeCourse(simulation, state, army, now, {
      leg: standingAt(positionAt(army.leg, now), now),
    });
  });
}

/** Changes how an army behaves in battle. It takes effect from the next round. */
export async function setStance(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  stance: ArmyStance,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    army.stance = stance;
    military.state.changedArmies.add(army.id);
  });
}

/** Orders an army's guns to fire at something from a distance (spec 14.10). */
export async function bombardArmy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  target: BombardmentTarget,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    const { simulation, state, now } = military;
    refuseInBattle(military, army);
    if (gunReach(simulation, state, army, now) === null) {
      throw new AppError(409, 'NO_ARTILLERY', `${nameOf(military, army)} has no artillery.`);
    }
    requireTarget(military, army, target);
    orderBombardment(simulation, state, army, target, now);
  });
}

/** Whether there is something there that the army may fire at. */
function requireTarget(military: Military, army: ArmyState, target: BombardmentTarget): void {
  const { state } = military;
  if (target.kind === 'building') {
    const building = state.buildings.get(target.id);
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'That building is gone.');
    if (building.ownerId === army.ownerId) {
      throw new AppError(409, 'OWN_BUILDING', 'Choose a building of another player.');
    }
    return;
  }
  if (target.kind === 'army') {
    const enemy = state.armies.get(target.id);
    if (!enemy) throw new AppError(404, 'TARGET_NOT_FOUND', 'That army no longer exists.');
    if (enemy.ownerId === army.ownerId) {
      throw new AppError(409, 'OWN_ARMY', 'Choose an army of another player.');
    }
    if (wonBeside(state, army, enemy.ownerId)) {
      throw new AppError(409, 'ALLIED_ARMY', 'You have just fought on the same side.');
    }
    return;
  }
  const battle = state.battles.get(target.id);
  if (!battle || battle.completedAt !== null) throw battleNotFound();
  const present = battle.participants.filter(
    (p) => p.side === target.side && (p.status === 'fighting' || p.status === 'retreating'),
  );
  if (present.some((p) => p.ownerId === army.ownerId)) {
    throw new AppError(409, 'OTHER_SIDE', 'Your own army is on that side.');
  }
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

/** Sends an army after another player's convoy, to raid it where they meet (spec 8.10). */
export async function raidConvoy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  convoyId: string,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    const { simulation, state, now } = military;
    refuseInBattle(military, army);
    const convoy = state.convoys.get(convoyId);
    if (!convoy) throw new AppError(404, 'CONVOY_NOT_FOUND', 'That convoy is no longer there.');
    if (convoy.ownerId === playerId) {
      throw new AppError(409, 'OWN_CONVOY', 'Choose a convoy of another player.');
    }
    if (convoy.safeFrom === playerId) {
      throw new AppError(409, 'TRADE_CONVOY', 'It delivers what you have traded yourself.');
    }
    pursueConvoy(simulation, state, army, convoy, now);
  });
}

/** Sends an army to a convoy of its owner, to stay with it until it arrives (spec 8.10). */
export async function escortConvoyWith(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  convoyId: string,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    const { simulation, state, now } = military;
    refuseInBattle(military, army);
    const convoy = state.convoys.get(convoyId);
    if (convoy?.ownerId !== playerId) {
      throw new AppError(404, 'CONVOY_NOT_FOUND', 'You have no such convoy on the road.');
    }
    escortConvoy(simulation, state, army, convoy, now);
  });
}

/** Whether an army raids every convoy of others that comes close. */
export async function setRaiding(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  raiding: boolean,
): Promise<Army> {
  return giveOrder(ctx, world, playerId, armyId, (military, army) => {
    army.raiding = raiding;
    military.state.changedArmies.add(army.id);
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
 * How far each army of a player would have to march to a place by the way over
 * land, and whether it would get there (spec 12.8).
 */
export async function previewMarch(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  { x, y, range, onLand }: z.output<typeof armyRouteQuerySchema>,
): Promise<ArmyRouteResponse> {
  const to = { x: Math.min(x, world.width), y: Math.min(y, world.height) };
  const { router, starts } = await readWorld(ctx, async () => {
    const now = await getGameTime(ctx, ctx.db, world.id);
    const starts = (await loadArmies(ctx.db, { worldId: world.id }))
      .filter((a) => a.ownerPlayerId === playerId)
      .map((a) => ({ armyId: a.id, from: positionAt(legOf(a), now) }));
    const { movement } = ctx.definitions.config.army;
    return { router: await ctx.routes.of(ctx.db, world.id, movement), starts };
  });
  // Outside the turn: a long search holds up nobody.
  await Promise.all(starts.map(({ from }) => ctx.routes.prepare(router, from, to)));
  const routes = starts.map(({ armyId, from }) => {
    const route = router.find(from, to, onLand);
    const points = range > 0 ? cutWithin(route.points, to, range) : route.points;
    const end = points.at(-1)!;
    // It gets there if it ends in range, or on the spot.
    const reaches = range > 0 ? distanceBetween(end, to) <= range + 1e-6 : route.reaches;
    return { armyId, distance: routeLength({ points }), reaches };
  });
  return { routes };
}

/** Armies that get to where they were going at a moment in game time (ms). */
export const armiesArrivingAt = (db: DbExecutor, worldId: string, at: number): string[] =>
  memoryOf(db)
    .armies.by('world', worldId)
    .filter((a) => a.arrivalAt.getTime() === at)
    .map((a) => a.id)
    .sort();

/**
 * Tells the owners of armies that they have arrived. The armies are there
 * already, by the clock. One that was stopped on the way, or has something to
 * do where it arrives, has messages of its own.
 */
export async function announceArrivals(
  tx: Transaction,
  armyIds: readonly string[],
  at: number,
): Promise<void> {
  for (const id of armyIds) {
    const [army] = await loadArmies(tx, { id });
    if (!army || army.targetBuildingId || army.arrivalAt.getTime() !== at) continue;
    // It comes and goes with convoys all the time.
    if (memoryOf(tx).schedules.by('escort', id).length > 0) continue;
    const place = `(${Math.floor(army.destinationX)}, ${Math.floor(army.destinationY)})`;
    await publishToPlayer(tx, army.ownerPlayerId, 'player.notification', {
      message: `${army.name} arrived at ${place}.`,
    });
  }
}

async function giveOrder(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  order: (military: Military, army: ArmyState, tx: Transaction) => void | Promise<void>,
): Promise<Army> {
  const military = await commandWorld(ctx, world.id, async (tx, m) => {
    await order(m, ownArmy(m, playerId, armyId), tx);
  });
  return ownView(military, armyId);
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
  return records.get(army.id)?.name ?? 'The army';
}

/** The army as its owner sees it after a command. */
export function ownView({ state, records, simulation, now }: Military, armyId: string): Army {
  const army = state.armies.get(armyId);
  const record = records.get(armyId);
  if (!army || !record) throw new Error(`Army ${armyId} could not be read back`);
  const view = {
    definitions: simulation.registry,
    research: state.research.get(army.ownerId) ?? [],
    now,
  };
  const holdings = { units: army.units, supplies: army.supplies };
  return toArmy(record, holdings, view);
}
