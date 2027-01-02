import { MINUTE_MS } from '../clock/game-clock';
import { spoilsOf, strikeDamage } from '../buildings/damage';
import type { DefinitionRegistry } from '../definitions/registry';
import { serviceRadius } from '../economy/storage';
import type { CompletedResearch } from '../research/research';
import {
  addUnits,
  healedWounds,
  resolveRound,
  retreatLosses,
  retreatPercent,
  subtractUnits,
  unitTotal,
  type Combatant,
  type Situation,
  type Stance,
} from './combat';
import { nameBattle, roundLuck } from './fate';
import {
  areaOf,
  comeNear,
  cutWithin,
  firstContact,
  interceptLeg,
  leavesCircleAt,
} from './encounters';
import {
  considerConvoys,
  considerEscorts,
  goesAlong,
  setPace,
  type ConvoyOccurrence,
  type ConvoyState,
} from './convoys';
import type { RouteFinder } from '../world/router';
import { considerFire } from './fire';
import { recoverLosses, type Recovery } from './recovery';
import {
  armySpeed,
  distanceBetween,
  isMoving,
  positionAt,
  standingAt,
  type MapPoint,
  type MovementLeg,
  legThrough,
} from './movement';
import {
  researchEffects,
  SUPPLY_RESOURCES,
  supplyCapacity,
  supplyNeed,
  useSupplies,
  type Supplies,
} from './supply';

/**
 * The military simulation of one world (spec 13 to 16).
 *
 * `advanceMilitary` jumps from one occurrence to the next in the order they
 * happen: armies meeting, joining, leaving, rounds of battle, units going into
 * buildings and coming out, strikes at buildings, and the fire of guns (see
 * `fire.ts`). Only the state decides what comes next, so it does not matter how often or how late
 * it is called. Everything it needs is passed in, and it reports what happened
 * for the caller to store.
 *
 * To simulate in small time steps one day, for example with path finding,
 * replace the inside of `advanceMilitary`; its callers can stay as they are.
 */

export type SideNumber = 1 | 2;
export type Units = Record<string, number>;

/** What an army's guns are ordered to fire at (spec 14.10). */
export type Bombardment =
  | { kind: 'building'; id: string }
  | { kind: 'army'; id: string }
  | { kind: 'battle'; id: string; side: SideNumber };

export interface ArmyState {
  id: string;
  ownerId: string;
  units: Units;
  leg: MovementLeg;
  /** The battle it is in, also while retreating from it. */
  battleId: string | null;
  /** It cannot be drawn into a battle before this moment. */
  engageableFrom: number;
  /** The army it is trying to catch. */
  pursuing: string | null;
  /** The battle it was sent to, and on whose side. */
  joining: { battleId: string; side: SideNumber } | null;
  /** Armies that won together leave each other alone until one of them gets an order. */
  victoryBattleId: string | null;
  /**
   * The building it was sent to, and what to do there. Unlike other orders this
   * one outlives a battle that the army wins: it walks on afterwards.
   */
  target: BuildingOrder | null;
  /** When it strikes its target next. Null unless it is there, attacking. */
  nextStrikeAt: number | null;
  stance: Stance;
  /** Damage not yet cost a unit, by unit type, as it was at `woundedAt`. It heals. */
  wounds: Units;
  woundedAt: number;
  /** Ammunition, fuel and shells it carries. */
  supplies: Supplies;
  /** What its guns are ordered to fire at. It outlives nothing: a battle ends it. */
  bombard: Bombardment | null;
  /** When it fires next. Null until it has fired once. */
  nextBombardAt: number | null;
  /**
   * Set while it delivers traded units (spec 10.5): the other party of the
   * trade, whose armies and buildings leave it alone. The next order ends it.
   */
  safeConduct: string | null;
  /** The convoy it is sent to raid. */
  convoy: string | null;
  /** Whether it raids every convoy of others that comes close. Stays until it is changed. */
  raiding: boolean;
  /**
   * The convoy of its owner that it protects (spec 8.10). Like a target, this
   * outlives a battle that the army wins: it goes after the convoy afterwards.
   */
  escorting: string | null;
}

/** An army as it is when it comes into being: standing, unhurt, with empty wagons. */
export const newArmy = (
  army: Pick<ArmyState, 'id' | 'ownerId' | 'units' | 'leg'> & Partial<ArmyState>,
): ArmyState => ({
  battleId: null,
  engageableFrom: army.leg.departureAt,
  pursuing: null,
  joining: null,
  victoryBattleId: null,
  target: null,
  nextStrikeAt: null,
  stance: 'standard',
  wounds: {},
  woundedAt: 0,
  supplies: { ammunition: 0, fuel: 0, shells: 0 },
  bombard: null,
  nextBombardAt: null,
  safeConduct: null,
  convoy: null,
  raiding: false,
  escorting: null,
  ...army,
});

export interface BuildingOrder {
  buildingId: string;
  /** Go inside, or destroy it. */
  order: 'station' | 'attack';
}

/** A standing building, as far as armies are concerned. */
export interface BuildingState {
  id: string;
  ownerId: string;
  /** Definition id. */
  type: string;
  /** Its centre, in tiles. */
  position: MapPoint;
  /** When its construction is, or was, finished. */
  activeFrom: number;
  health: number;
  damagedAt: number | null;
  /** The units inside. */
  units: Units;
  /** Units that will be finished here, unless the building is damaged first. */
  training: { completesAt: number; units: Units } | null;
  /** The units inside attack enemies who come close. */
  defensive: boolean;
  /** When its guns can fire again. Null until they have fired. */
  nextFireAt: number | null;
  /** For one with an upkeep: the time that has been paid for (spec 7.6). */
  supplied?: { from: number; until: number } | null;
}

export type ParticipantStatus = 'fighting' | 'retreating' | 'retreated' | 'destroyed' | 'survived';

export interface ParticipantState {
  armyId: string;
  ownerId: string;
  side: SideNumber;
  status: ParticipantStatus;
  joinedAt: number;
  leftAt: number | null;
  /** Everything it brought in. What is left is this less the losses. */
  initialUnits: Units;
  losses: Units;
  /** It had dug in before the battle reached it, and has not moved since. */
  dugIn: boolean;
}

export interface BattleState {
  id: string;
  name: string;
  /** Decides everything random about it. Players must never see it. */
  seed: number;
  location: MapPoint;
  startedAt: number;
  completedAt: number | null;
  /** Null when completed. */
  nextRoundAt: number | null;
  /** Rounds fought so far. */
  round: number;
  /** Null while it lasts, and when nobody was left. */
  winner: SideNumber | null;
  participants: ParticipantState[];
}

export interface MilitaryState {
  armies: Map<string, ArmyState>;
  /** Battles in progress, and those completed since the state was loaded. */
  battles: Map<string, BattleState>;
  /** All that stand. Destroyed ones are taken out. */
  buildings: Map<string, BuildingState>;
  /** Those on their way. */
  convoys: Map<string, ConvoyState>;
  /** The moment up to which everything has happened. Nothing can happen before it. */
  now: number;
  /** Completed research by player. */
  research: ReadonlyMap<string, readonly CompletedResearch[]>;
  /** The supplies in each player's central inventory, from which armies load. */
  stores: Map<string, Supplies>;
  /** The supplies in each warehouse that is set to supply what is around it, by building. */
  depots: Map<string, Supplies>;
  /** Ids of what changed, for the caller to store. */
  changedArmies: Set<string>;
  changedBattles: Set<string>;
  changedConvoys: Set<string>;
  /** Buildings whose guns have fired. */
  changedBuildings: Set<string>;
}

type BattleOccurrence = { battleId: string } & (
  | { type: 'battle_started'; armyIds: [string, string] }
  | { type: 'army_joined'; armyId: string }
  | {
      type: 'round_fought';
      round: number;
      /** Units lost, by army. */
      losses: Record<string, Units>;
      /** What buildings close by have got out of them, by army. */
      recovered: Record<string, Recovery[]>;
      /** Units left on each side. */
      sizes: [number, number];
      /** What each army fought with and against. */
      conditions: Record<string, Situation>;
    }
  | { type: 'army_retreated'; armyId: string; losses: Units; recovered: Recovery[] }
  | { type: 'army_destroyed'; armyId: string }
  | { type: 'battle_ended'; winner: SideNumber | null }
);

/** `armyId` is the army that went in, came out, or attacks. */
type BuildingOccurrence = { buildingId: string; armyId: string } & (
  | { type: 'army_stationed'; units: Units }
  /** The units of a building came out, as a new army, against `enemyArmyId`. */
  | { type: 'guards_deployed'; units: Units; enemyArmyId: string }
  | { type: 'siege_started' }
  /** The army has become too weak to do any damage. */
  | { type: 'siege_abandoned' }
  /** There is no way over land to the building of its order, which it gives up. */
  | { type: 'order_unreachable' }
  | { type: 'building_damaged'; health: number }
  /**
   * `captured` units have joined the army. A building that falls to bombardment
   * has nobody there to take anything from it.
   */
  | { type: 'building_destroyed'; captured: Units; bombarded: boolean }
);

/** Fire from a distance. `armyId` is the army that was hit. */
type FireOccurrence = { armyId: string; losses: Units } & (
  { type: 'building_fired'; buildingId: string } | { type: 'army_shelled'; byArmyId: string }
);

export type MilitaryOccurrence = { at: number } & (
  | BattleOccurrence
  | BuildingOccurrence
  | FireOccurrence
  | ConvoyOccurrence
  | { type: 'bombardment_ended'; armyId: string }
);

export interface SimulationContext {
  registry: DefinitionRegistry;
  /** Makes ids for new battles and armies. */
  newId: () => string;
  /** Makes their seeds: whole numbers from 0 up to 2^32. */
  newSeed: () => number;
  /** Terrain id of a tile of the world. */
  terrainAt: (x: number, y: number) => string | undefined;
  /** Finds the way over land for convoys (spec 12.8). Without it they go straight. */
  route?: RouteFinder;
  /** The same for armies, which need not be stopped by the same ground. */
  march?: RouteFinder;
}

export const isInBattle = (p: ParticipantState): boolean =>
  p.status === 'fighting' || p.status === 'retreating';

export const otherSide = (side: SideNumber): SideNumber => (side === 1 ? 2 : 1);

/** Carries out everything that is due up to and including `until`, in order. */
export function advanceMilitary(
  ctx: SimulationContext,
  state: MilitaryState,
  until: number,
): MilitaryOccurrence[] {
  const log: MilitaryOccurrence[] = [];
  for (;;) {
    const next = findNext(ctx, state);
    if (!next || next.at > until) break;
    state.now = next.at;
    next.apply(log);
  }
  state.now = Math.max(state.now, until);
  // Armies that wait at a depot load whatever has come in.
  const stations = new Map<string, BuildingState[]>();
  for (const army of [...state.armies.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (isMoving(army.leg, state.now)) continue;
    const own = stations.get(army.ownerId) ?? stationsOf(ctx, state, army.ownerId);
    stations.set(army.ownerId, own);
    resupply(ctx, state, army, state.now, own);
  }
  return log;
}

/** When something happens next if nobody gives another order. */
export const nextMilitaryMoment = (ctx: SimulationContext, state: MilitaryState): number | null =>
  findNext(ctx, state)?.at ?? null;

/**
 * Gives an army a new course, which in a battle means retreating, or standing
 * to fight again. Armies in pursuit of this one adjust.
 */
export function changeCourse(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  now: number,
  order: { leg: MovementLeg } & Partial<
    Pick<ArmyState, 'pursuing' | 'joining' | 'target' | 'bombard' | 'convoy' | 'escorting'>
  >,
): void {
  partFromAllies(ctx, army, now);
  // An army that stays where it stands has been standing there all along.
  const from = positionAt(army.leg, now);
  const stays =
    !isMoving(army.leg, now) &&
    !isMoving(order.leg, now) &&
    distanceBetween(from, order.leg.destination) <= THERE;
  const leg = stays ? standingAt(from, army.leg.arrivalAt) : order.leg;
  const battle = army.battleId && state.battles.get(army.battleId);
  const participant = battle && battle.participants.find((p) => p.armyId === army.id);
  if (participant) {
    participant.status = isMoving(leg, now) ? 'retreating' : 'fighting';
    if (isMoving(leg, now)) participant.dugIn = false;
    state.changedBattles.add(battle.id);
  }
  const escorted = army.escorting === null ? undefined : state.convoys.get(army.escorting);
  const leaves = escorted !== undefined && goesAlong(army, escorted);
  army.leg = leg;
  army.escorting = null;
  // The convoy need not wait for this army any more.
  if (leaves) setPace(ctx, state, escorted, now);
  army.pursuing = order.pursuing ?? null;
  army.joining = order.joining ?? null;
  army.target = order.target ?? null;
  army.nextStrikeAt = null;
  army.bombard = order.bombard ?? null;
  army.nextBombardAt = null;
  army.safeConduct = null;
  army.convoy = order.convoy ?? null;
  army.escorting = order.escorting ?? null;
  state.changedArmies.add(army.id);
  adjustPursuers(ctx, state, army, now);
}

/** Winners who leave their allies get time to walk away before they are rivals again. */
function partFromAllies(ctx: SimulationContext, army: ArmyState, now: number): void {
  if (army.victoryBattleId === null) return;
  army.victoryBattleId = null;
  army.engageableFrom = Math.max(army.engageableFrom, now + truce(ctx));
}

/** Sends an army to meet another one, wherever that will be. */
export function pursue(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  target: ArmyState,
  now: number,
): void {
  partFromAllies(ctx, army, now); // First, because it decides when they can meet.
  changeCourse(ctx, state, army, now, {
    leg: pursuitLeg(ctx, state, army, target, now),
    pursuing: target.id,
  });
}

/** Sends an army to a building, to go inside or to attack it. */
export function sendToBuilding(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  target: BuildingOrder,
  now: number,
): void {
  const building = state.buildings.get(target.buildingId);
  if (!building) throw new Error(`Building ${target.buildingId} is not standing`);
  changeCourse(ctx, state, army, now, {
    leg: approachLeg(ctx, state, army, building.position, rangeOf(ctx, target.order), now),
    target,
  });
}

/** The way over land for an army from one place to another (spec 12.8). */
export const marchWay = (
  ctx: SimulationContext,
  from: MapPoint,
  to: MapPoint,
  /** The army has to end on ground that it can cross, unlike at a building. */
  onLand = false,
): MapPoint[] => ctx.march?.(from, to, onLand).points ?? [from, to];

/** A march through points, at the speed that an army has now. */
function legAlong(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  points: readonly MapPoint[],
  now: number,
): MovementLeg {
  const speed = speedOf(ctx, state, army, now);
  if (speed <= 0) throw new Error(`Army ${army.id} cannot move`);
  return points.length > 1 ? legThrough(points, now, speed) : standingAt(points[0]!, now);
}

/** The way from where an army is now to a point, at the speed it has now. */
export function marchLeg(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  to: MapPoint,
  now: number,
  onLand = false,
): MovementLeg {
  return legAlong(ctx, state, army, marchWay(ctx, positionAt(army.leg, now), to, onLand), now);
}

/**
 * The march from where an army is to within `range` of a place. Where there is no
 * way so close, it goes as far as it can.
 */
export function approachLeg(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  place: MapPoint,
  range: number,
  now: number,
): MovementLeg {
  const from = positionAt(army.leg, now);
  if (distanceBetween(from, place) <= range + THERE) return standingAt(from, now);
  const way = marchWay(ctx, from, place);
  return legAlong(ctx, state, army, range > 0 ? cutWithin(way, place, range) : way, now);
}

/** How fast an army sets out: it loads what it can first. */
export function speedOf(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  now: number,
): number {
  resupply(ctx, state, army, now);
  const research = state.research.get(army.ownerId) ?? [];
  return armySpeed(ctx.registry, army.units, research, now, army.supplies.fuel === 0);
}

/** Takes an army out of the world: destroyed, or emptied by its owner. */
export function removeArmy(state: MilitaryState, armyId: string): void {
  state.armies.delete(armyId);
  state.changedArmies.add(armyId);
  for (const other of state.armies.values()) {
    if (other.bombard?.kind === 'army' && other.bombard.id === armyId) {
      endBombardment(state, other);
    }
    if (other.pursuing !== armyId) continue;
    other.pursuing = null; // It finishes its walk.
    state.changedArmies.add(other.id);
  }
}

export function endBombardment(state: MilitaryState, army: ArmyState): void {
  army.bombard = null;
  army.nextBombardAt = null;
  state.changedArmies.add(army.id);
}

// --- Surroundings and supplies (spec 14.9, 14.11) ---

export const effectsOf = (
  ctx: SimulationContext,
  state: MilitaryState,
  playerId: string,
  at: number,
) => researchEffects(ctx.registry, state.research.get(playerId) ?? [], at);

/** The buildings of a player at which armies can load: garrisons and capitals. */
const stationsOf = (
  ctx: SimulationContext,
  state: MilitaryState,
  ownerId: string,
): BuildingState[] =>
  [...state.buildings.values()].filter((b) => {
    if (b.ownerId !== ownerId) return false;
    const definition = ctx.registry.buildings.get(b.type);
    return definition !== undefined && (!!definition.garrison || definition.effects !== null);
  });

/** Those at which an army can load now: a garrison next to it, or a capital that it is anywhere around. */
function loadingPlaces(
  ctx: SimulationContext,
  stations: readonly BuildingState[],
  army: ArmyState,
  at: number,
): BuildingState[] {
  const position = positionAt(army.leg, at);
  const { interactionRange } = ctx.registry.config.army;
  return stations.filter((b) => {
    const definition = ctx.registry.buildings.get(b.type);
    if (b.activeFrom > at || !definition) return false;
    const distance = distanceBetween(b.position, position);
    return (
      (definition.garrison !== undefined && distance <= interactionRange) ||
      (definition.effects !== null && distance <= definition.effects.supportRadius)
    );
  });
}

/**
 * The warehouses of a player that supply one of these places by themselves
 * (spec 8.9), the nearest to any of them first.
 */
export function depotsAround(
  ctx: SimulationContext,
  state: MilitaryState,
  ownerId: string,
  places: readonly MapPoint[],
  at: number,
): Supplies[] {
  const found: { id: string; distance: number; supplies: Supplies }[] = [];
  for (const [id, supplies] of state.depots) {
    const building = state.buildings.get(id);
    const radius = building && serviceRadius(ctx.registry, building.type, 'supplies');
    if (!radius || building.ownerId !== ownerId) continue;
    if (building.activeFrom > at || building.damagedAt !== null) continue;
    const distance = Math.min(...places.map((p) => distanceBetween(building.position, p)));
    if (distance <= radius) found.push({ id, distance, supplies });
  }
  return found
    .sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : 1))
    .map((d) => d.supplies);
}

/** Whether there is any of a resource where a player's armies could load it, wherever that is. */
function ownerHas(state: MilitaryState, ownerId: string, resource: keyof Supplies): boolean {
  if ((state.stores.get(ownerId)?.[resource] ?? 0) > 0) return true;
  for (const [id, supplies] of state.depots) {
    if (supplies[resource] > 0 && state.buildings.get(id)?.ownerId === ownerId) return true;
  }
  return false;
}

/**
 * Fills an army's wagons as far as possible: from warehouses around it or around
 * the garrison it is at, and then, at a garrison, from its owner's inventory.
 */
export function resupply(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  at: number,
  /** From `stationsOf`, if the caller has it already. */
  stations?: readonly BuildingState[],
): void {
  const { supplyCapacityPercent } = effectsOf(ctx, state, army.ownerId, at);
  const capacity = supplyCapacity(ctx.registry, army.units, supplyCapacityPercent);
  // Every army that stands comes here whenever anything happens in the world, so
  // one that has all it can carry does not look around for places.
  const lacking = SUPPLY_RESOURCES.filter((r) => army.supplies[r] < capacity[r]);
  if (!lacking.some((r) => ownerHas(state, army.ownerId, r))) return;
  const places = loadingPlaces(ctx, stations ?? stationsOf(ctx, state, army.ownerId), army, at);
  const main = places.length > 0 ? state.stores.get(army.ownerId) : undefined;
  const around = [positionAt(army.leg, at), ...places.map((b) => b.position)];
  const sources = [...depotsAround(ctx, state, army.ownerId, around, at), ...(main ? [main] : [])];
  for (const resource of lacking) {
    for (const source of sources) {
      const taken = Math.min(capacity[resource] - army.supplies[resource], source[resource]);
      if (taken <= 0) continue;
      army.supplies = { ...army.supplies, [resource]: army.supplies[resource] + taken };
      source[resource] -= taken;
      state.changedArmies.add(army.id);
    }
  }
}

/** Takes what one round, or volley, needs from an army's wagons. */
export function spendSupplies(state: MilitaryState, army: ArmyState, need: Supplies) {
  const left = { ...army.supplies };
  const levels = useSupplies(left, need);
  if (SUPPLY_RESOURCES.some((r) => left[r] !== army.supplies[r])) state.changedArmies.add(army.id);
  army.supplies = left;
  return levels;
}

/** Whether an army has stood long enough to have dug in. */
export const hasDugIn = (
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  at: number,
): boolean =>
  !isMoving(army.leg, at) &&
  at - army.leg.arrivalAt >= effectsOf(ctx, state, army.ownerId, at).digInMinutes * MINUTE_MS;

/** The ground an army stands on, the buildings around it, and how it behaves. */
export function situationOf(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  at: number,
  dugIn: boolean,
): Situation {
  const position = positionAt(army.leg, at);
  const { coverRange } = ctx.registry.config.battle;
  let cover = 0;
  let capital = 0;
  // The best of each counts; several do not add up.
  for (const b of state.buildings.values()) {
    const definition = ctx.registry.buildings.get(b.type);
    if (!definition || b.ownerId !== army.ownerId || b.activeFrom > at) continue;
    const distance = distanceBetween(b.position, position);
    if (distance <= coverRange) cover = Math.max(cover, definition.cover ?? 0);
    const { effects } = definition;
    if (effects && distance <= effects.supportRadius) {
      capital = Math.max(capital, effects.defenceBonusPercent);
    }
  }
  if (capital > 0) capital += effectsOf(ctx, state, army.ownerId, at).defenceBonusPercent;
  const terrain = ctx.terrainAt(Math.floor(position.x), Math.floor(position.y));
  return { ...(terrain && { terrain }), dugIn, stance: army.stance, cover, capital };
}

/** Brings an army's wounds up to date. They heal out of battle, not during one. */
export function healArmy(ctx: SimulationContext, army: ArmyState, at: number): void {
  if (Object.keys(army.wounds).length === 0) return;
  army.wounds = healedWounds(ctx.registry, army.units, army.wounds, army.woundedAt, at);
  army.woundedAt = at;
}

/** An army as the combat rules see it. */
export const combatantOf = (
  army: ArmyState,
  fighting: boolean,
  situation: Situation,
): Combatant => ({ units: army.units, wounds: army.wounds, fighting, situation });

// --- What happens next ---

interface Upcoming {
  at: number;
  /** Decides between things that happen at the same moment. */
  rank: number;
  key: string;
  apply: (log: MilitaryOccurrence[]) => void;
}

/**
 * Leaving comes before arriving, and arriving before the round, so newcomers
 * fight in it. Buildings come after armies: units that have just come out fight
 * before they would go back in, and before anyone strikes the building. Convoys
 * come last: an escort is fought, or closes up, before its convoy is raided, and
 * one that has just arrived is safe. A toll is paid before there is a raid.
 */
export const RANK = {
  leave: 0,
  join: 1,
  meet: 2,
  guard: 3,
  guns: 4,
  bombard: 5,
  building: 6,
  deliver: 7,
  escort: 8,
  toll: 9,
  raid: 10,
  round: 11,
} as const;

/** Offers something that could happen next; the earliest of them does. */
export type Consider = (
  time: number | null,
  rank: number,
  key: string,
  apply: (at: number, log: MilitaryOccurrence[]) => void,
) => void;

function findNext(ctx: SimulationContext, state: MilitaryState): Upcoming | null {
  const { engagementRadius } = ctx.registry.config.battle;
  let next: Upcoming | null = null;
  const consider: Consider = (time, rank, key, apply) => {
    if (time === null) return;
    const at = Math.max(time, state.now); // An order or a new unit may make something overdue.
    const sooner =
      !next ||
      at < next.at ||
      (at === next.at && (rank < next.rank || (rank === next.rank && key < next.key)));
    if (sooner) next = { at, rank, key, apply: (log) => apply(at, log) };
  };

  const active = [...state.battles.values()].filter((b) => b.completedAt === null);
  const free = [...state.armies.values()].filter((a) => a.battleId === null);

  for (const battle of active) {
    consider(battle.nextRoundAt, RANK.round, battle.id, (at, log) =>
      fightRound(ctx, state, battle, at, log),
    );
    for (const p of battle.participants) {
      const army = p.status === 'retreating' && state.armies.get(p.armyId);
      if (!army) continue;
      consider(
        leavesCircleAt(army.leg, battle.location, engagementRadius),
        RANK.leave,
        p.armyId,
        (at, log) => leaveBattle(ctx, state, battle, p, army, at, log),
      );
    }
    const fighting = battle.participants.flatMap(
      (p) => (isInBattle(p) && state.armies.get(p.armyId)) || [],
    );
    for (const army of free) {
      // Nobody is drawn into a fight against a party it has a safe conduct with.
      if (fighting.some((other) => haveSafeConduct(army, other))) continue;
      const from = Math.max(army.leg.departureAt, army.engageableFrom, battle.startedAt);
      consider(
        firstContact(
          army.leg,
          standingAt(battle.location, battle.startedAt),
          engagementRadius,
          from,
        ),
        RANK.join,
        army.id,
        (at, log) => joinBattle(ctx, state, battle, army, at, log),
      );
    }
  }

  const areas = free.map((army) => areaOf(army.leg));
  free.forEach((a, i) => {
    for (let j = i + 1; j < free.length; j++) {
      const b = free[j]!;
      if (!comeNear(areas[i]!, areas[j]!, engagementRadius) || !areHostile(a, b)) continue;
      const from = Math.max(
        a.leg.departureAt,
        b.leg.departureAt,
        a.engageableFrom,
        b.engageableFrom,
      );
      consider(
        firstContact(a.leg, b.leg, engagementRadius, from),
        RANK.meet,
        a.id < b.id ? `${a.id}${b.id}` : `${b.id}${a.id}`,
        (at, log) => startBattle(ctx, state, a, b, at, log),
      );
    }
  });

  for (const army of free) {
    if (!army.target || army.pursuing !== null) continue;
    const { target } = army;
    consider(army.nextStrikeAt ?? army.leg.arrivalAt, RANK.building, army.id, (at, log) =>
      actAtBuilding(ctx, state, army, target, at, log),
    );
  }

  for (const building of state.buildings.values()) {
    const radius = building.defensive && garrisonOf(ctx, building)?.defensiveRadius;
    const manned = radius ? mannedFrom(building) : null;
    if (!radius || manned === null) continue;
    for (const enemy of state.armies.values()) {
      if (!isTargetFor(state, building, enemy)) continue;
      const from = Math.max(state.now, manned, enemy.leg.departureAt, enemy.engageableFrom);
      consider(
        firstContact(enemy.leg, standingAt(building.position, 0), radius, from),
        RANK.guard,
        `${building.id}${enemy.id}`,
        (at, log) => deployGuards(ctx, state, building, enemy, at, log),
      );
    }
  }
  considerFire(ctx, state, consider);
  considerConvoys(ctx, state, consider);
  considerEscorts(ctx, state, consider);
  return next;
}

/** Whether one of the two is delivering traded units to or from the other's owner. */
export const haveSafeConduct = (a: ArmyState, b: ArmyState): boolean =>
  a.safeConduct === b.ownerId || b.safeConduct === a.ownerId;

const areHostile = (a: ArmyState, b: ArmyState): boolean =>
  a.ownerId !== b.ownerId &&
  !haveSafeConduct(a, b) &&
  (a.victoryBattleId === null || a.victoryBattleId !== b.victoryBattleId);

// --- What it does ---

const truce = (ctx: SimulationContext) => ctx.registry.config.battle.truceMinutes * MINUTE_MS;

function startBattle(
  ctx: SimulationContext,
  state: MilitaryState,
  a: ArmyState,
  b: ArmyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  // Whoever has been on the spot for longer is side 1.
  const [first, second] =
    a.leg.departureAt < b.leg.departureAt ||
    (a.leg.departureAt === b.leg.departureAt && a.id < b.id)
      ? [a, b]
      : [b, a];
  const p = positionAt(a.leg, at);
  const q = positionAt(b.leg, at);
  const seed = ctx.newSeed();
  const battle: BattleState = {
    id: ctx.newId(),
    name: nameBattle(ctx.registry.battleNames, seed),
    seed,
    location: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 },
    startedAt: at,
    completedAt: null,
    nextRoundAt: at + ctx.registry.config.battle.roundMinutes * MINUTE_MS,
    round: 0,
    winner: null,
    participants: [],
  };
  state.battles.set(battle.id, battle);
  enter(ctx, state, battle, first, 1, at);
  enter(ctx, state, battle, second, 2, at);
  log.push({ type: 'battle_started', battleId: battle.id, at, armyIds: [first.id, second.id] });
}

function joinBattle(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  army: ArmyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  enter(ctx, state, battle, army, sideFor(state, battle, army, at), at);
  log.push({ type: 'army_joined', battleId: battle.id, at, armyId: army.id });
}

/** Whose side an arriving army takes (spec 13.4). */
function sideFor(
  state: MilitaryState,
  battle: BattleState,
  army: ArmyState,
  at: number,
): SideNumber {
  const kin = battle.participants.find((p) => p.ownerId === army.ownerId);
  if (kin) return kin.side;
  if (army.joining?.battleId === battle.id) return army.joining.side;
  const prey = battle.participants.find((p) => p.armyId === army.pursuing);
  if (prey) return otherSide(prey.side);

  const position = positionAt(army.leg, at);
  let nearest: { side: SideNumber; distance: number } | null = null;
  for (const p of battle.participants) {
    const other = isInBattle(p) && state.armies.get(p.armyId);
    if (!other) continue;
    const distance = distanceBetween(position, positionAt(other.leg, at));
    if (!nearest || distance < nearest.distance) nearest = { side: p.side, distance };
  }
  return nearest ? otherSide(nearest.side) : 1;
}

function enter(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  army: ArmyState,
  side: SideNumber,
  at: number,
): void {
  const dugIn = hasDugIn(ctx, state, army, at); // Before it is told to stand here.
  healArmy(ctx, army, at);
  changeCourse(ctx, state, army, at, {
    leg: standingAt(positionAt(army.leg, at), at),
    target: army.target,
    escorting: army.escorting,
  });
  army.battleId = battle.id;
  const entry = { side, status: 'fighting' as const, joinedAt: at, leftAt: null, dugIn };
  const earlier = battle.participants.find((p) => p.armyId === army.id);
  if (earlier) {
    // Back after a retreat, perhaps with fresh troops.
    Object.assign(earlier, entry, { initialUnits: addUnits(army.units, earlier.losses) });
  } else {
    battle.participants.push({
      ...entry,
      armyId: army.id,
      ownerId: army.ownerId,
      initialUnits: { ...army.units },
      losses: {},
    });
  }
  state.changedBattles.add(battle.id);
}

function fightRound(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const line = (side: SideNumber) => linesOf(state, battle, side);
  type Line = ReturnType<typeof line>;
  const conditions: Record<string, Situation> = {};
  const combatants = (side: Line) =>
    side.map(({ p, army }) => {
      const fighting = p.status === 'fighting';
      resupply(ctx, state, army, at);
      // Those who run do not shoot, so they use nothing.
      const supply = fighting
        ? spendSupplies(state, army, supplyNeed(ctx.registry, army.units))
        : { ammunition: 1, fuel: 1, shells: 1 };
      const situation = {
        ...situationOf(ctx, state, army, at, fighting && p.dugIn),
        supply,
      };
      conditions[army.id] = situation;
      return combatantOf(army, fighting, situation);
    });
  const sideSize = (side: Line) => side.reduce((n, { army }) => n + unitTotal(army.units), 0);
  const [one, two] = [line(1), line(2)];
  const [resultsOne, resultsTwo] = resolveRound(
    ctx.registry,
    combatants(one),
    combatants(two),
    roundLuck(battle.seed, battle.round),
  );

  const losses: Record<string, Units> = {};
  const recovered: Record<string, Recovery[]> = {};
  const destroyed: { army: ArmyState; side: SideNumber }[] = [];
  const results = [...resultsOne, ...resultsTwo];
  [...one, ...two].forEach(({ p, army }, i) => {
    const result = results[i];
    if (!result) return;
    army.wounds = result.wounds;
    army.woundedAt = at;
    state.changedArmies.add(army.id);
    if (unitTotal(result.losses) === 0) return;
    losses[army.id] = result.losses;
    loseUnits(state, p, army, result.losses);
    recovered[army.id] = recoverLosses(ctx, state, battle, p.ownerId, p.losses, result.losses, at);
    if (unitTotal(army.units) > 0) return;
    p.status = 'destroyed';
    p.leftAt = at;
    destroyed.push({ army, side: p.side });
  });
  for (const { army, side } of destroyed) {
    captureSupplies(ctx, state, battle, army, otherSide(side));
    removeArmy(state, army.id);
  }
  battle.round++;
  battle.nextRoundAt = at + ctx.registry.config.battle.roundMinutes * MINUTE_MS;
  state.changedBattles.add(battle.id);
  log.push({
    type: 'round_fought',
    battleId: battle.id,
    at,
    round: battle.round,
    losses,
    recovered,
    sizes: [sideSize(one), sideSize(two)],
    conditions,
  });
  for (const { army } of destroyed) {
    log.push({ type: 'army_destroyed', battleId: battle.id, at, armyId: army.id });
  }
  endIfDecided(ctx, state, battle, at, log);
}

/** The armies of one side that are in a battle now. */
export const linesOf = (state: MilitaryState, battle: BattleState, side: SideNumber) =>
  battle.participants.flatMap((p) => {
    const army = p.side === side && isInBattle(p) && state.armies.get(p.armyId);
    return army ? [{ p, army }] : [];
  });

/** The largest army of the enemy takes part of what a destroyed army carried. */
function captureSupplies(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  destroyed: ArmyState,
  captors: SideNumber,
): void {
  const [captor] = linesOf(state, battle, captors)
    .map(({ army }) => army)
    .filter((army) => unitTotal(army.units) > 0)
    .sort((a, b) => unitTotal(b.units) - unitTotal(a.units) || (a.id < b.id ? -1 : 1));
  if (!captor) return;
  const { capturedShare } = ctx.registry.config.supply;
  for (const resource of SUPPLY_RESOURCES) {
    const taken = Math.floor(destroyed.supplies[resource] * capturedShare);
    if (taken === 0) continue;
    captor.supplies = { ...captor.supplies, [resource]: captor.supplies[resource] + taken };
    state.changedArmies.add(captor.id);
  }
}

/** A retreating army gets away, at a price, and cannot be caught again at once. */
function leaveBattle(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  p: ParticipantState,
  army: ArmyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const enemy = linesOf(state, battle, otherSide(p.side)).reduce<Units>(
    (sum, line) => addUnits(sum, line.army.units),
    {},
  );
  const percent = retreatPercent(ctx.registry, army.units, enemy, army.stance);
  const losses = retreatLosses(army.units, percent);
  loseUnits(state, p, army, losses);
  const recovered = recoverLosses(ctx, state, battle, p.ownerId, p.losses, losses, at);
  p.status = 'retreated';
  p.leftAt = at;
  army.battleId = null;
  army.engageableFrom = at + truce(ctx);
  state.changedBattles.add(battle.id);
  adjustPursuers(ctx, state, army, at);
  log.push({ type: 'army_retreated', battleId: battle.id, at, armyId: army.id, losses, recovered });
  endIfDecided(ctx, state, battle, at, log);
}

export function loseUnits(
  state: MilitaryState,
  p: ParticipantState,
  army: ArmyState,
  losses: Units,
) {
  army.units = subtractUnits(army.units, losses);
  p.losses = addUnits(p.losses, losses);
  state.changedArmies.add(army.id);
}

/** A battle ends when one side, or both, has nobody left in it (spec 14.6). */
export function endIfDecided(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const left = battle.participants.filter(isInBattle);
  const winner = left[0]?.side ?? null;
  if (left.some((p) => p.side !== winner)) return;

  battle.completedAt = at;
  battle.nextRoundAt = null;
  battle.winner = winner;
  state.changedBattles.add(battle.id);
  for (const p of left) {
    const army = state.armies.get(p.armyId);
    const wasRetreating = p.status === 'retreating';
    p.status = 'survived';
    p.leftAt = at;
    if (!army) continue;
    army.battleId = null;
    if (wasRetreating) {
      army.engageableFrom = at + truce(ctx); // It keeps walking, away from its allies too.
    } else {
      // One that stood has been standing all the while.
      if (isMoving(army.leg, at)) army.leg = standingAt(positionAt(army.leg, at), at);
      army.engageableFrom = at;
      army.victoryBattleId = battle.id;
    }
    state.changedArmies.add(army.id);
    adjustPursuers(ctx, state, army, at);
  }
  dropAttacksOnAllies(state, battle);
  for (const army of state.armies.values()) {
    if (army.bombard?.kind === 'battle' && army.bombard.id === battle.id) {
      endBombardment(state, army);
    }
  }
  log.push({ type: 'battle_ended', battleId: battle.id, at, winner });
}

/** Nobody goes on to attack the building of somebody they have just won with. */
function dropAttacksOnAllies(state: MilitaryState, battle: BattleState): void {
  for (const p of battle.participants) {
    const army = p.status === 'survived' && state.armies.get(p.armyId);
    if (!army || army.target?.order !== 'attack') continue;
    const owner = state.buildings.get(army.target.buildingId)?.ownerId;
    if (owner && wonBeside(state, army, owner)) army.target = null;
  }
}

/** Whether an army won its last battle together with a player, and has had no order since. */
export function wonBeside(state: MilitaryState, army: ArmyState, playerId: string): boolean {
  const battle = army.victoryBattleId && state.battles.get(army.victoryBattleId);
  return (
    !!battle && battle.participants.some((p) => p.ownerId === playerId && p.side === battle.winner)
  );
}

// --- Buildings (spec 16) ---

/** Close enough to count as being there, in tiles. */
export const THERE = 1e-6;

export const garrisonOf = (ctx: SimulationContext, building: BuildingState) =>
  ctx.registry.buildings.get(building.type)?.garrison;

/** How close an army has to be to carry out an order at a building: in range, or on it. */
const rangeOf = (ctx: SimulationContext, order: BuildingOrder['order']): number =>
  order === 'station' ? 0 : ctx.registry.config.siege.range;

/** An army without anything else to do carries out its order at a building, or walks there. */
function actAtBuilding(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  target: BuildingOrder,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const building = state.buildings.get(target.buildingId);
  const possible =
    building &&
    (target.order === 'attack'
      ? building.ownerId !== army.ownerId
      : building.ownerId === army.ownerId &&
        building.activeFrom <= at &&
        garrisonOf(ctx, building) !== undefined);
  if (!possible) {
    dropOrder(state, army);
    return;
  }
  const range = rangeOf(ctx, target.order);
  if (distanceBetween(positionAt(army.leg, at), building.position) > range + THERE) {
    // A battle or a pursuit has taken it elsewhere, or this is as far as it can get.
    const leg = approachLeg(ctx, state, army, building.position, range, at);
    if (!isMoving(leg, at)) {
      dropOrder(state, army);
      log.push({ type: 'order_unreachable', at, armyId: army.id, buildingId: building.id });
      return;
    }
    army.leg = leg;
    army.nextStrikeAt = null;
    state.changedArmies.add(army.id);
    adjustPursuers(ctx, state, army, at);
  } else if (target.order === 'station') {
    enterBuilding(state, army, building, at, log);
  } else {
    attackBuilding(ctx, state, army, building, at, log);
  }
}

function dropOrder(state: MilitaryState, army: ArmyState): void {
  army.target = null;
  army.nextStrikeAt = null;
  state.changedArmies.add(army.id);
}

function enterBuilding(
  state: MilitaryState,
  army: ArmyState,
  building: BuildingState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  building.units = addUnits(building.units, army.units);
  // What it carried goes back into the inventory.
  const store = state.stores.get(army.ownerId);
  if (store) for (const resource of SUPPLY_RESOURCES) store[resource] += army.supplies[resource];
  army.supplies = { ammunition: 0, fuel: 0, shells: 0 };
  removeArmy(state, army.id);
  log.push({
    type: 'army_stationed',
    at,
    armyId: army.id,
    buildingId: building.id,
    units: army.units,
  });
}

/** Begins an attack, or strikes. Whoever is inside comes out first. */
function attackBuilding(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  building: BuildingState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const { strikeMinutes } = ctx.registry.config.siege;
  const about = { at, armyId: army.id, buildingId: building.id };
  const fortified = ctx.registry.buildings.get(building.type)?.fortified === true;
  const damage = strikeDamage(ctx.registry, army.units, fortified);
  if (damage === 0) {
    dropOrder(state, army);
    log.push({ type: 'siege_abandoned', ...about });
    return;
  }
  const begins = army.nextStrikeAt === null;
  army.nextStrikeAt = at + strikeMinutes * MINUTE_MS;
  // Nobody may attack under the protection of a truce.
  army.engageableFrom = Math.min(army.engageableFrom, at);
  state.changedArmies.add(army.id);
  if (begins) log.push({ type: 'siege_started', ...about });

  const manned = garrisonOf(ctx, building) ? mannedFrom(building) : null;
  if (manned !== null && manned <= at) {
    deployGuards(ctx, state, building, army, at, log);
    return;
  }
  if (begins) return;

  building.health -= damage;
  building.damagedAt ??= at;
  if (building.health > 0) {
    log.push({ type: 'building_damaged', ...about, health: building.health });
    return;
  }
  const captured = spoilsOf(ctx.registry, unitsIn(building, at)).units;
  army.units = addUnits(army.units, captured);
  removeBuilding(state, building.id);
  log.push({ type: 'building_destroyed', ...about, captured, bombarded: false });
}

/** Takes a destroyed building out, and the orders that were about it. */
export function removeBuilding(state: MilitaryState, buildingId: string): void {
  state.buildings.delete(buildingId);
  for (const army of state.armies.values()) {
    if (army.target?.buildingId === buildingId) dropOrder(state, army); // It finishes its walk.
    if (army.bombard?.kind === 'building' && army.bombard.id === buildingId) {
      endBombardment(state, army);
    }
  }
}

/** Whether units being trained are, or will be, finished before damage stops it. */
const willBeTrained = ({ training, damagedAt }: BuildingState): boolean =>
  training !== null && (damagedAt === null || training.completesAt <= damagedAt);

/** From when there are units in a building; null if there will be none. */
export function mannedFrom(building: BuildingState): number | null {
  if (unitTotal(building.units) > 0) return -Infinity;
  const { training } = building;
  return training && willBeTrained(building) && unitTotal(training.units) > 0
    ? training.completesAt
    : null;
}

export function unitsIn(building: BuildingState, at: number): Units {
  const { training } = building;
  return training && training.completesAt <= at && willBeTrained(building)
    ? addUnits(building.units, training.units)
    : building.units;
}

/** Whether the units in a defensive building go after an army once it is close. */
export const isTargetFor = (
  state: MilitaryState,
  building: BuildingState,
  army: ArmyState,
): boolean =>
  army.ownerId !== building.ownerId &&
  army.safeConduct !== building.ownerId &&
  !isRetreating(state, army) &&
  !wonBeside(state, army, building.ownerId);

const isRetreating = (state: MilitaryState, army: ArmyState): boolean =>
  army.battleId !== null &&
  state.battles
    .get(army.battleId)
    ?.participants.some((p) => p.armyId === army.id && p.status === 'retreating') === true;

/**
 * Everyone inside a building comes out against an army. They go after it if
 * they have to, and back inside when there is nobody left to fight.
 */
export function deployGuards(
  ctx: SimulationContext,
  state: MilitaryState,
  building: BuildingState,
  enemy: ArmyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const units = unitsIn(building, at);
  if (building.training && building.training.completesAt <= at && willBeTrained(building)) {
    building.training = null;
  }
  building.units = {};
  const guards = newArmy({
    id: ctx.newId(),
    ownerId: building.ownerId,
    units,
    leg: standingAt(building.position, at),
  });
  state.armies.set(guards.id, guards);
  pursue(ctx, state, guards, enemy, at);
  guards.target = { buildingId: building.id, order: 'station' };
  log.push({
    type: 'guards_deployed',
    at,
    armyId: guards.id,
    buildingId: building.id,
    units,
    enemyArmyId: enemy.id,
  });
}

// --- Pursuit ---

function pursuitLeg(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  target: ArmyState,
  now: number,
): MovementLeg {
  const speed = speedOf(ctx, state, army, now);
  return interceptLeg(
    positionAt(army.leg, now),
    speed,
    target.leg,
    now,
    Math.max(army.engageableFrom, target.engageableFrom),
    (from, to) => marchWay(ctx, from, to),
  );
}

/** Armies in pursuit follow every change of course. Each adjusts once, even if they chase in a circle. */
export function adjustPursuers(
  ctx: SimulationContext,
  state: MilitaryState,
  target: ArmyState,
  now: number,
  adjusted: Set<string> = new Set([target.id]),
): void {
  for (const army of state.armies.values()) {
    if (army.pursuing !== target.id || adjusted.has(army.id)) continue;
    adjusted.add(army.id);
    army.leg = pursuitLeg(ctx, state, army, target, now);
    state.changedArmies.add(army.id);
    adjustPursuers(ctx, state, army, now, adjusted);
  }
}
