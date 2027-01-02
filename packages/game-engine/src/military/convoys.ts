import { boostAt, boostsFor, isWorking, type AuraSite } from '../buildings/auras';
import { MINUTE_MS } from '../clock/game-clock';
import type { DefinitionRegistry } from '../definitions/registry';
import { countOf, fitInto, isKeep, isRecycler } from '../economy/storage';
import type { UnitCounts } from './combat';
import { firstContact, interceptLeg } from './encounters';
import {
  distanceBetween,
  isMoving,
  legThrough,
  positionAt,
  standingAt,
  wayAhead,
  type MapPoint,
  type MovementLeg,
} from './movement';
import {
  adjustPursuers,
  changeCourse,
  effectsOf,
  marchWay,
  RANK,
  speedOf,
  THERE,
  wonBeside,
  type ArmyState,
  type BuildingState,
  type Consider,
  type MilitaryOccurrence,
  type MilitaryState,
  type SimulationContext,
} from './simulation';

/**
 * Convoys: goods on their way from one store to another, and the armies that
 * raid them (spec 8.10). They are part of the military simulation because
 * raids, arrivals and battles have to happen in the right order.
 */

export interface ConvoyState {
  id: string;
  ownerId: string;
  leg: MovementLeg;
  /** Resources and items, by asset. */
  goods: Record<string, number>;
  /** How many trophies it carries. Nobody can take those. */
  trophies: number;
  /** Whether it brings home what an army has taken. Only that goes to a keep. */
  isPlunder?: boolean;
  /** The store it goes to: a warehouse, or a capital for the main inventory. */
  destinationId: string;
  /** The store it left from, to which it turns back if there is no way on. */
  originId?: string | null;
  /** Nobody can raid it before this moment. */
  raidableFrom: number;
  /** The other party of the trade that it delivers, who leaves it alone. */
  safeFrom: string | null;
  /** The players who have had their toll from it. */
  tolledBy: readonly string[];
}

export type ConvoyOccurrence = { convoyId: string } &
  /** Null when its owner has no store left: then it reaches the main inventory all the same. */
  (
    | { type: 'convoy_arrived'; buildingId: string | null }
    /** Its store is gone, so it turns to another. */
    | { type: 'convoy_redirected'; buildingId: string }
    /** It has waited where there is no way on, and gives up: it makes for this store instead. */
    | { type: 'convoy_turned_back'; buildingId: string }
    /** It has paid a toll at somebody's building. */
    | { type: 'convoy_tolled'; buildingId: string; taken: Record<string, number> }
    | {
        type: 'convoy_raided';
        armyId: string;
        taken: Record<string, number>;
        /** Whether nothing is left of it. */
        emptied: boolean;
        /** The convoy that brings the plunder home; null when the raider has no store. */
        plunder: ConvoyState | null;
      }
  );

/** Whether goods can be sent to and from a building: it is a warehouse, or a capital. */
export const isStore = (
  ctx: Pick<SimulationContext, 'registry'>,
  building: Pick<BuildingState, 'type' | 'activeFrom'>,
  at: number,
): boolean => {
  const definition = ctx.registry.buildings.get(building.type);
  return building.activeFrom <= at && (!!definition?.storage || !!definition?.effects);
};

/**
 * Whether goods can go to a building by themselves. A keep only takes what was
 * looted (spec 8.13), and what is to be destroyed is for the player to say (spec 8.16).
 */
export const takesGoods = (
  ctx: Pick<SimulationContext, 'registry'>,
  building: Pick<BuildingState, 'type' | 'activeFrom'>,
  at: number,
): boolean =>
  isStore(ctx, building, at) &&
  !isKeep(ctx.registry, building.type) &&
  !isRecycler(ctx.registry, building.type);

/**
 * The store of a player closest to a point. Plunder goes to the closest keep if
 * there is one, however far that is, and other goods never do.
 */
export function nearestStore(
  ctx: SimulationContext,
  state: MilitaryState,
  ownerId: string,
  point: MapPoint,
  at: number,
  isPlunder = false,
  /** Which of them will do. */
  suits: (b: BuildingState) => boolean = () => true,
): BuildingState | null {
  const closest = (test: (b: BuildingState) => boolean) => {
    let nearest: { building: BuildingState; distance: number } | null = null;
    for (const building of state.buildings.values()) {
      if (building.ownerId !== ownerId || !test(building) || !suits(building)) continue;
      const distance = distanceBetween(building.position, point);
      if (
        !nearest ||
        distance < nearest.distance ||
        (distance === nearest.distance && building.id < nearest.building.id)
      ) {
        nearest = { building, distance };
      }
    }
    return nearest?.building ?? null;
  };
  const keep = isPlunder
    ? closest((b) => isStore(ctx, b, at) && isKeep(ctx.registry, b.type))
    : null;
  return keep ?? closest((b) => takesGoods(ctx, b, at));
}

/**
 * Tiles per game hour of a convoy, whatever it carries. Research speeds up all of
 * them; auras count as far as both ends of the way have them (spec 7.6).
 */
export function convoySpeed(
  registry: DefinitionRegistry,
  /** Buildings of the convoy's owner, by tile. */
  own: readonly AuraSite[],
  [start, destination]: readonly [MapPoint, MapPoint],
  researchPercent: number,
  at: number,
): number {
  const boost = (point: MapPoint) => {
    const [x, y] = [Math.floor(point.x), Math.floor(point.y)];
    // What stands there gets the boost. Along the road there is nothing.
    const place = own.find((b) => b.x === x && b.y === y);
    return place ? boostAt(boostsFor(registry, place, own), 'convoy_speed', at) : 0;
  };
  const percent = researchPercent + Math.min(boost(start), boost(destination));
  return registry.config.convoy.speed * (1 + percent / 100);
}

/** A building of the simulation as far as auras are concerned. */
const siteOf = (b: BuildingState): AuraSite => ({
  ...b,
  x: Math.floor(b.position.x),
  y: Math.floor(b.position.y),
});

/** The way over land from one place to another (spec 12.8). */
export const routeFor = (ctx: SimulationContext, from: MapPoint, to: MapPoint): MapPoint[] =>
  ctx.route?.(from, to).points ?? [from, to];

/**
 * The journey of a convoy of a player to a destination: by the way over land that
 * is given, which ends short of it if there is no way. Armies that go along can
 * only slow it down.
 */
export function convoyLeg(
  ctx: SimulationContext,
  state: MilitaryState,
  ownerId: string,
  start: MapPoint,
  destination: MapPoint,
  at: number,
  escorts: readonly ArmyState[] = [],
  way: readonly MapPoint[] = routeFor(ctx, start, destination),
): MovementLeg {
  const own = [...state.buildings.values()].filter((b) => b.ownerId === ownerId).map(siteOf);
  const { convoySpeedPercent } = effectsOf(ctx, state, ownerId, at);
  const speed = Math.min(
    convoySpeed(ctx.registry, own, [start, destination], convoySpeedPercent, at),
    ...escorts.map((army) => speedOf(ctx, state, army, at)),
  );
  return legThrough(way.length > 1 ? way : [way[0]!, way[0]!], at, speed);
}

/** Where a convoy is going: its store, or where it was headed if that is gone. */
const goalOf = (state: MilitaryState, convoy: ConvoyState): MapPoint =>
  state.buildings.get(convoy.destinationId)?.position ?? convoy.leg.destination;

/** Whether its way ends short of where it is going, because there is no way there. */
export const isStranded = (leg: MovementLeg, goal: MapPoint): boolean =>
  distanceBetween(leg.destination, goal) > THERE;

/** When something happens to a convoy by itself: it arrives, or gives up waiting. */
export const convoyDueAt = (
  ctx: Pick<SimulationContext, 'registry'>,
  state: Pick<MilitaryState, 'buildings'>,
  { leg, destinationId }: ConvoyState,
): number => {
  const store = state.buildings.get(destinationId);
  return store && isStranded(leg, store.position)
    ? leg.arrivalAt + ctx.registry.config.convoy.strandedWaitMinutes * MINUTE_MS
    : leg.arrivalAt;
};

/** Whether an army is with the convoy that it protects: then they have the same way. */
export const goesAlong = (army: ArmyState, { id, leg }: ConvoyState): boolean =>
  army.escorting === id &&
  army.battleId === null &&
  army.leg.departureAt === leg.departureAt &&
  army.leg.arrivalAt === leg.arrivalAt &&
  distanceBetween(army.leg.destination, leg.destination) === 0;

const escortsOf = (state: MilitaryState, convoy: ConvoyState): ArmyState[] =>
  [...state.armies.values()].filter((army) => goesAlong(army, convoy));

/** Sends a convoy on from where it is, with its escorts. Those who are after it adjust. */
function setCourse(
  ctx: SimulationContext,
  state: MilitaryState,
  convoy: ConvoyState,
  escorts: readonly ArmyState[],
  at: number,
  /** The way ahead, if it stays on the one it has. Otherwise a way is looked for. */
  way?: readonly MapPoint[],
): void {
  const position = positionAt(convoy.leg, at);
  const goal = goalOf(state, convoy);
  convoy.leg = convoyLeg(ctx, state, convoy.ownerId, position, goal, at, escorts, way);
  state.changedConvoys.add(convoy.id);
  for (const army of state.armies.values()) {
    if (escorts.includes(army)) army.leg = { ...convoy.leg };
    else if (army.convoy === convoy.id) army.leg = huntLeg(ctx, state, army, convoy, at);
    else if (army.escorting === convoy.id && army.battleId === null)
      army.leg = followLeg(ctx, state, army, convoy, at);
    else continue;
    state.changedArmies.add(army.id);
    adjustPursuers(ctx, state, army, at);
  }
}

/** Lets a convoy go as fast as it can with the armies that are with it now. */
export const setPace = (
  ctx: SimulationContext,
  state: MilitaryState,
  convoy: ConvoyState,
  at: number,
): void => keepCourse(ctx, state, convoy, escortsOf(state, convoy), at);

const keepCourse = (
  ctx: SimulationContext,
  state: MilitaryState,
  convoy: ConvoyState,
  escorts: readonly ArmyState[],
  at: number,
): void => setCourse(ctx, state, convoy, escorts, at, wayAhead(convoy.leg, at));

/** Sends an army to a convoy of its owner, to stay with it until it arrives. */
export function escortConvoy(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  convoy: ConvoyState,
  now: number,
): void {
  changeCourse(ctx, state, army, now, {
    leg: standingAt(positionAt(army.leg, now), now),
    escorting: convoy.id,
  });
  closeUp(ctx, state, army, convoy, now);
}

/** An escort that is close to its convoy falls in with it. Any other goes after it. */
function closeUp(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  convoy: ConvoyState,
  at: number,
): void {
  if (isBeside(ctx, army, convoy, at)) {
    keepCourse(ctx, state, convoy, [...escortsOf(state, convoy), army], at);
    return;
  }
  army.leg = followLeg(ctx, state, army, convoy, at);
  state.changedArmies.add(army.id);
  adjustPursuers(ctx, state, army, at);
}

const isBeside = (
  ctx: SimulationContext,
  army: ArmyState,
  convoy: ConvoyState,
  at: number,
): boolean =>
  distanceBetween(positionAt(army.leg, at), positionAt(convoy.leg, at)) <=
  ctx.registry.config.army.interactionRange + THERE;

const followLeg = (
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  convoy: ConvoyState,
  now: number,
): MovementLeg =>
  interceptLeg(
    positionAt(army.leg, now),
    speedOf(ctx, state, army, now),
    convoy.leg,
    now,
    now,
    (from, to) => marchWay(ctx, from, to),
  );

/** Offers the moments at which escorts reach their convoys, or set out after them. */
export function considerEscorts(
  ctx: SimulationContext,
  state: MilitaryState,
  consider: Consider,
): void {
  const { interactionRange } = ctx.registry.config.army;
  for (const army of state.armies.values()) {
    if (army.escorting === null || army.battleId !== null) continue;
    const convoy = state.convoys.get(army.escorting);
    if (!convoy || goesAlong(army, convoy)) continue;
    const meets = firstContact(army.leg, convoy.leg, interactionRange, state.now);
    // One that has got as close as it can waits, until the convoy changes its course.
    if (meets === null && !isMoving(army.leg, state.now)) {
      const next = followLeg(ctx, state, army, convoy, state.now);
      if (distanceBetween(next.destination, positionAt(army.leg, state.now)) <= THERE) continue;
    }
    consider(meets ?? army.leg.arrivalAt, RANK.escort, army.id, (at) =>
      closeUp(ctx, state, army, convoy, at),
    );
  }
}

/** How many goods an army can carry off at once. Decoys carry nothing. */
export const plunderCapacity = (
  { registry }: Pick<SimulationContext, 'registry'>,
  { units }: { units: UnitCounts },
): number =>
  Object.entries(units).reduce((n, [id, k]) => n + (registry.units.get(id)?.appearsAs ? 0 : k), 0) *
  registry.config.convoy.plunderPerUnit;

/** Sends an army after a convoy, to raid it wherever they meet. */
export function pursueConvoy(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  convoy: ConvoyState,
  now: number,
): void {
  changeCourse(ctx, state, army, now, {
    leg: huntLeg(ctx, state, army, convoy, now),
    convoy: convoy.id,
  });
}

const huntLeg = (
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  convoy: ConvoyState,
  now: number,
): MovementLeg =>
  interceptLeg(
    positionAt(army.leg, now),
    speedOf(ctx, state, army, now),
    convoy.leg,
    now,
    convoy.raidableFrom,
    (from, to) => marchWay(ctx, from, to),
  );

/** Whether an army would raid a convoy if it came close enough. */
const wants = (
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  convoy: ConvoyState,
): boolean =>
  army.battleId === null &&
  army.ownerId !== convoy.ownerId &&
  army.ownerId !== convoy.safeFrom &&
  countOf(convoy.goods) > 0 &&
  plunderCapacity(ctx, army) > 0 &&
  (army.convoy === convoy.id || (army.raiding && !wonBeside(state, army, convoy.ownerId)));

/** Offers every arrival, and every raid that is coming. */
export function considerConvoys(
  ctx: SimulationContext,
  state: MilitaryState,
  consider: Consider,
): void {
  const { raidRange } = ctx.registry.config.convoy;
  for (const convoy of state.convoys.values()) {
    const store = state.buildings.get(convoy.destinationId);
    if (store?.ownerId !== convoy.ownerId) {
      // Destroyed, or it belongs to somebody else now.
      consider(state.now, RANK.deliver, convoy.id, (at, log) =>
        redirect(ctx, state, convoy, at, log),
      );
      continue;
    }
    const stranded = isStranded(convoy.leg, store.position);
    consider(convoyDueAt(ctx, state, convoy), RANK.deliver, convoy.id, (at, log) => {
      // It has come as far as it can, and has waited there.
      if (stranded) return turnBack(ctx, state, convoy, at, log);
      removeConvoy(state, convoy.id);
      log.push({ type: 'convoy_arrived', at, convoyId: convoy.id, buildingId: store.id });
    });
    for (const building of state.buildings.values()) {
      const definition = ctx.registry.buildings.get(building.type);
      if (!definition?.toll || !owesToll(convoy, building)) continue;
      const { toll } = definition;
      const from = Math.max(state.now, convoy.leg.departureAt, building.activeFrom);
      if (!isWorking(definition, building, from)) continue;
      consider(
        firstContact(standingAt(building.position, 0), convoy.leg, toll.radius, from),
        RANK.toll,
        `${convoy.id}${building.id}`,
        (at, log) => payToll(state, convoy, building, toll.percent, at, log),
      );
    }
    for (const army of state.armies.values()) {
      if (!wants(ctx, state, army, convoy)) continue;
      const from = Math.max(convoy.leg.departureAt, army.leg.departureAt, convoy.raidableFrom);
      consider(
        firstContact(army.leg, convoy.leg, raidRange, from),
        RANK.raid,
        `${convoy.id}${army.id}`,
        (at, log) => raid(ctx, state, army, convoy, at, log),
      );
    }
  }
}

/** Each player takes a toll from a convoy once, and never from what they trade with its owner. */
const owesToll = (convoy: ConvoyState, { ownerId }: BuildingState): boolean =>
  ownerId !== convoy.ownerId && ownerId !== convoy.safeFrom && !convoy.tolledBy.includes(ownerId);

/** Leaves a share of each good at a building, rounded down (spec 8.11). */
function payToll(
  state: MilitaryState,
  convoy: ConvoyState,
  building: BuildingState,
  percent: number,
  at: number,
  log: MilitaryOccurrence[],
): void {
  convoy.tolledBy = [...convoy.tolledBy, building.ownerId];
  state.changedConvoys.add(convoy.id);
  const taken: Record<string, number> = {};
  for (const [id, n] of Object.entries(convoy.goods)) {
    const share = Math.floor((n * percent) / 100);
    if (share === 0) continue;
    taken[id] = share;
    if (n > share) convoy.goods[id] = n - share;
    else delete convoy.goods[id];
  }
  if (countOf(taken) === 0) return;
  log.push({
    type: 'convoy_tolled',
    at,
    convoyId: convoy.id,
    buildingId: building.id,
    taken,
  });
}

/** Takes a convoy off the map, and the orders that were about it. */
function removeConvoy(state: MilitaryState, convoyId: string): void {
  state.convoys.delete(convoyId);
  state.changedConvoys.add(convoyId);
  for (const army of state.armies.values()) {
    if (army.convoy !== convoyId && army.escorting !== convoyId) continue;
    // They finish their walk.
    if (army.convoy === convoyId) army.convoy = null;
    if (army.escorting === convoyId) army.escorting = null;
    state.changedArmies.add(army.id);
  }
}

/**
 * After waiting where there is no way on, a convoy looks once more, and if there
 * still is none it makes for the store it left from. Where that is not its
 * owner's (traded goods, plunder) or is gone, it takes the nearest it can reach.
 */
function turnBack(
  ctx: SimulationContext,
  state: MilitaryState,
  convoy: ConvoyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const escorts = escortsOf(state, convoy);
  const position = positionAt(convoy.leg, at);
  const goal = goalOf(state, convoy);
  const reaches = (to: MapPoint) => ctx.route?.(position, to).reaches ?? true;
  if (!reaches(goal)) {
    const origin = convoy.originId ? state.buildings.get(convoy.originId) : undefined;
    const home =
      origin?.ownerId === convoy.ownerId && isStore(ctx, origin, at) && reaches(origin.position)
        ? origin
        : nearestStore(ctx, state, convoy.ownerId, position, at, convoy.isPlunder, (b) =>
            reaches(b.position),
          );
    // With nowhere to go it keeps waiting.
    if (home) {
      convoy.destinationId = home.id;
      log.push({ type: 'convoy_turned_back', at, convoyId: convoy.id, buildingId: home.id });
    }
  }
  setCourse(ctx, state, convoy, escorts, at);
}

function redirect(
  ctx: SimulationContext,
  state: MilitaryState,
  convoy: ConvoyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const position = positionAt(convoy.leg, at);
  const store = nearestStore(ctx, state, convoy.ownerId, position, at, convoy.isPlunder);
  if (!store) {
    removeConvoy(state, convoy.id);
    log.push({ type: 'convoy_arrived', at, convoyId: convoy.id, buildingId: null });
    return;
  }
  convoy.destinationId = store.id;
  setCourse(ctx, state, convoy, escortsOf(state, convoy), at);
  log.push({ type: 'convoy_redirected', at, convoyId: convoy.id, buildingId: store.id });
}

/**
 * An army takes what it can carry. That forms a convoy of its own to the
 * raider's nearest store, and can be raided in turn. Both are left alone for a
 * while afterwards.
 */
function raid(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  convoy: ConvoyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const pause = ctx.registry.config.convoy.raidPauseMinutes * MINUTE_MS;
  const taken = fitInto(convoy.goods, plunderCapacity(ctx, army));
  for (const [id, n] of Object.entries(taken)) {
    const left = (convoy.goods[id] ?? 0) - n;
    if (left > 0) convoy.goods[id] = left;
    else delete convoy.goods[id];
  }
  convoy.raidableFrom = at + pause;
  state.changedConvoys.add(convoy.id);
  // Nobody may raid under the protection of a truce.
  army.engageableFrom = Math.min(army.engageableFrom, at);
  state.changedArmies.add(army.id);

  const position = positionAt(convoy.leg, at);
  const home = nearestStore(ctx, state, army.ownerId, position, at, true);
  const plunder: ConvoyState | null = home && {
    id: ctx.newId(),
    ownerId: army.ownerId,
    leg: convoyLeg(ctx, state, army.ownerId, position, home.position, at),
    goods: { ...taken },
    trophies: 0,
    isPlunder: true,
    destinationId: home.id,
    originId: null,
    raidableFrom: at + pause,
    safeFrom: null,
    tolledBy: [],
  };
  if (plunder) {
    state.convoys.set(plunder.id, plunder);
    state.changedConvoys.add(plunder.id);
  }
  const emptied = countOf(convoy.goods) === 0 && convoy.trophies === 0;
  // The order has been carried out.
  if (army.convoy === convoy.id) {
    changeCourse(ctx, state, army, at, { leg: standingAt(positionAt(army.leg, at), at) });
  }
  if (emptied) removeConvoy(state, convoy.id);
  log.push({
    type: 'convoy_raided',
    at,
    convoyId: convoy.id,
    armyId: army.id,
    taken,
    emptied,
    plunder: plunder && { ...plunder, goods: { ...plunder.goods } },
  });
}
