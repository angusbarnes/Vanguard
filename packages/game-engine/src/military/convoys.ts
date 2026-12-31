import { MINUTE_MS } from '../clock/game-clock';
import { countOf, fitInto } from '../economy/storage';
import { unitTotal } from './combat';
import { firstContact, interceptLeg } from './encounters';
import {
  distanceBetween,
  positionAt,
  standingAt,
  travelTime,
  type MapPoint,
  type MovementLeg,
} from './movement';
import {
  changeCourse,
  RANK,
  speedOf,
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
  /** The store it goes to: a warehouse, or a capital for the main inventory. */
  destinationId: string;
  /** Nobody can raid it before this moment. */
  raidableFrom: number;
  /** The other party of the trade that it delivers, who leaves it alone. */
  safeFrom: string | null;
}

export type ConvoyOccurrence = { convoyId: string } &
  /** Null when its owner has no store left: then it reaches the main inventory all the same. */
  (
    | { type: 'convoy_arrived'; buildingId: string | null }
    /** Its store is gone, so it turns to another. */
    | { type: 'convoy_redirected'; buildingId: string }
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

/** The store of a player closest to a point. */
export function nearestStore(
  ctx: SimulationContext,
  state: MilitaryState,
  ownerId: string,
  point: MapPoint,
  at: number,
): BuildingState | null {
  let nearest: { building: BuildingState; distance: number } | null = null;
  for (const building of state.buildings.values()) {
    if (building.ownerId !== ownerId || !isStore(ctx, building, at)) continue;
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
}

/** The way of a convoy. All of them are equally fast. */
export function convoyLeg(
  ctx: SimulationContext,
  start: MapPoint,
  destination: MapPoint,
  at: number,
): MovementLeg {
  const { speed } = ctx.registry.config.convoy;
  return {
    start,
    destination,
    departureAt: at,
    arrivalAt: at + travelTime(distanceBetween(start, destination), speed),
  };
}

/** How many goods an army can carry off at once. */
export const plunderCapacity = (ctx: SimulationContext, army: Pick<ArmyState, 'units'>): number =>
  unitTotal(army.units) * ctx.registry.config.convoy.plunderPerUnit;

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
  );

/** Whether an army would raid a convoy if it came close enough. */
const wants = (state: MilitaryState, army: ArmyState, convoy: ConvoyState): boolean =>
  army.battleId === null &&
  army.ownerId !== convoy.ownerId &&
  army.ownerId !== convoy.safeFrom &&
  countOf(convoy.goods) > 0 &&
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
    consider(convoy.leg.arrivalAt, RANK.deliver, convoy.id, (at, log) => {
      removeConvoy(state, convoy.id);
      log.push({ type: 'convoy_arrived', at, convoyId: convoy.id, buildingId: store.id });
    });
    for (const army of state.armies.values()) {
      if (!wants(state, army, convoy)) continue;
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

/** Takes a convoy off the map, and the orders that were about it. */
function removeConvoy(state: MilitaryState, convoyId: string): void {
  state.convoys.delete(convoyId);
  state.changedConvoys.add(convoyId);
  for (const army of state.armies.values()) {
    if (army.convoy !== convoyId) continue;
    army.convoy = null; // It finishes its walk.
    state.changedArmies.add(army.id);
  }
}

function redirect(
  ctx: SimulationContext,
  state: MilitaryState,
  convoy: ConvoyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const position = positionAt(convoy.leg, at);
  const store = nearestStore(ctx, state, convoy.ownerId, position, at);
  if (!store) {
    removeConvoy(state, convoy.id);
    log.push({ type: 'convoy_arrived', at, convoyId: convoy.id, buildingId: null });
    return;
  }
  convoy.destinationId = store.id;
  convoy.leg = convoyLeg(ctx, position, store.position, at);
  state.changedConvoys.add(convoy.id);
  for (const army of state.armies.values()) {
    if (army.convoy !== convoy.id) continue;
    army.leg = huntLeg(ctx, state, army, convoy, at);
    state.changedArmies.add(army.id);
  }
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
  const home = nearestStore(ctx, state, army.ownerId, position, at);
  const plunder: ConvoyState | null = home && {
    id: ctx.newId(),
    ownerId: army.ownerId,
    leg: convoyLeg(ctx, position, home.position, at),
    goods: { ...taken },
    trophies: 0,
    destinationId: home.id,
    raidableFrom: at + pause,
    safeFrom: null,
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
