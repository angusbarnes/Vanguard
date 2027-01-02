import { beforeEach, describe, expect, it } from 'vitest';
import { HOUR_MS, MINUTE_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { convoyLeg, escortConvoy, goesAlong, pursueConvoy, type ConvoyState } from './convoys';
import { standingAt } from './movement';
import { Router } from '../world/router';
import { buildTravelGrid } from '../world/tile-search';
import {
  advanceMilitary,
  changeCourse,
  newArmy,
  type BuildingState,
  type MilitaryOccurrence,
  type MilitaryState,
  type SimulationContext,
} from './simulation';

/** Goods on the road, and those who are after them (spec 8.10). */

const registry = loadDefaultDefinitions();
const { speed, plunderPerUnit, raidPauseMinutes } = registry.config.convoy;
const DAY = 24 * HOUR_MS;

let state: MilitaryState;
let ctx: SimulationContext;
beforeEach(() => {
  let ids = 0;
  ctx = { registry, newId: () => `new-${++ids}`, newSeed: () => 7, terrainAt: () => undefined };
  state = {
    armies: new Map(),
    battles: new Map(),
    buildings: new Map(),
    now: 0,
    research: new Map(),
    stores: new Map(),
    depots: new Map(),
    convoys: new Map(),
    changedArmies: new Set(),
    changedBattles: new Set(),
    changedConvoys: new Set(),
    changedBuildings: new Set(),
  };
});

function building(id: string, ownerId: string, x: number, type = 'warehouse', y = 0) {
  const created: BuildingState = {
    id,
    ownerId,
    type,
    position: { x, y },
    activeFrom: 0,
    health: registry.buildings.get(type)!.health,
    damagedAt: null,
    units: {},
    training: null,
    defensive: false,
    nextFireAt: null,
  };
  state.buildings.set(id, created);
  return created;
}
function army(id: string, ownerId: string, x: number, units: Record<string, number>, y = 0) {
  const created = newArmy({ id, ownerId, units, leg: standingAt({ x, y }, 0) });
  created.supplies = { ammunition: 1e6, fuel: 1e6, shells: 1e6 };
  state.armies.set(id, created);
  return created;
}
/** Alice's convoy from x = 0 to her warehouse. */
function convoy(goods: Record<string, number>, more: Partial<ConvoyState> = {}) {
  const store = state.buildings.get('home') ?? building('home', 'alice', 24);
  const created: ConvoyState = {
    id: 'convoy',
    ownerId: 'alice',
    leg: convoyLeg(ctx, state, 'alice', { x: 0, y: 0 }, store.position, 0),
    goods,
    trophies: 0,
    destinationId: store.id,
    raidableFrom: 0,
    safeFrom: null,
    tolledBy: [],
    ...more,
  };
  state.convoys.set(created.id, created);
  return created;
}
const advance = (until: number) => advanceMilitary(ctx, state, until);
const of = <T extends MilitaryOccurrence['type']>(log: MilitaryOccurrence[], type: T) =>
  log.filter((o): o is Extract<MilitaryOccurrence, { type: T }> => o.type === type);

it('arrives after a time that depends on the distance alone', () => {
  convoy({ iron: 90_000 });
  const log = advance(DAY);
  expect(log).toEqual([
    { type: 'convoy_arrived', at: (24 / speed) * HOUR_MS, convoyId: 'convoy', buildingId: 'home' },
  ]);
  expect(state.convoys.size).toBe(0);
});

describe('when its store is gone', () => {
  it('turns to the nearest other one', () => {
    convoy({ iron: 5 });
    advance(HOUR_MS);
    state.buildings.delete('home');
    building('near', 'alice', 0, 'capital');
    building('far', 'alice', 24);
    building('theirs', 'bob', 6);
    building('no-store', 'alice', 6, 'factory');
    const log = advance(DAY);
    expect(of(log, 'convoy_redirected')).toMatchObject([{ at: HOUR_MS, buildingId: 'near' }]);
    expect(of(log, 'convoy_arrived')).toMatchObject([{ at: 2 * HOUR_MS, buildingId: 'near' }]);
  });

  it('does not lose anything, even without a store anywhere', () => {
    convoy({ iron: 5 });
    state.buildings.get('home')!.ownerId = 'bob';
    expect(of(advance(DAY), 'convoy_arrived')).toMatchObject([{ at: 0, buildingId: null }]);
  });
});

describe('a raid', () => {
  it('takes what the army can carry, and sends it home', () => {
    building('lair', 'bob', 12, 'warehouse', 10);
    convoy({ iron: 50, wood: 60 });
    const raiders = army('r', 'bob', 12, { cavalry: 4 });
    raiders.raiding = true;
    const log = advance(DAY);
    const [raid] = of(log, 'convoy_raided');
    expect(raid).toMatchObject({
      at: (11 / speed) * HOUR_MS,
      armyId: 'r',
      taken: { iron: 50, wood: 4 * plunderPerUnit - 50 },
      emptied: false,
    });
    expect(raid!.plunder).toMatchObject({ ownerId: 'bob', destinationId: 'lair' });
    // By the time it could be raided again it is far away.
    expect(raidPauseMinutes * speed).toBeGreaterThan(60);
    expect(of(log, 'convoy_raided')).toHaveLength(1);
    expect(of(log, 'convoy_arrived').map((o) => o.buildingId)).toEqual(['lair', 'home']);
  });

  it('leaves armies alone that were not told to raid, and friends of the trade', () => {
    convoy({ iron: 5 }, { safeFrom: 'carol' });
    army('b', 'bob', 6, { cavalry: 4 });
    army('c', 'carol', 12, { cavalry: 4 }).raiding = true;
    army('a', 'alice', 18, { cavalry: 4 }).raiding = true;
    expect(of(advance(DAY), 'convoy_raided')).toEqual([]);
  });

  it('is carried out by an army sent after the convoy, which then stands', () => {
    const prey = convoy({ iron: 5 });
    const hunter = army('h', 'bob', 6, { cavalry: 10 }, 6);
    pursueConvoy(ctx, state, hunter, prey, 0);
    const log = advance(DAY);
    expect(of(log, 'convoy_raided')).toMatchObject([
      { armyId: 'h', taken: { iron: 5 }, emptied: true, plunder: null },
    ]);
    expect(of(log, 'convoy_arrived')).toEqual([]);
    expect(hunter.convoy).toBeNull();
    expect(state.convoys.size).toBe(0);
  });

  it('has to get past the escort first', () => {
    convoy({ iron: 5 });
    const raiders = army('r', 'bob', 12, { cavalry: 10 });
    raiders.raiding = true;
    // It goes along with the convoy.
    const escort = army('e', 'alice', 0, { infantry: 200 });
    escort.leg = { ...state.convoys.get('convoy')!.leg };
    const log = advance(DAY);
    expect(of(log, 'battle_started')).toHaveLength(1);
    expect(of(log, 'convoy_raided')).toEqual([]);
    expect(of(log, 'convoy_arrived')).toHaveLength(1);
  });

  it('cannot take trophies, which travel on', () => {
    convoy({ iron: 5 }, { trophies: 1 });
    army('r', 'bob', 12, { cavalry: 10 }).raiding = true;
    const log = advance(DAY);
    expect(of(log, 'convoy_raided')).toMatchObject([{ emptied: false }]);
    expect(of(log, 'convoy_arrived')).toHaveLength(1);
  });

  it('is over for a while after one', () => {
    convoy({ iron: 100 });
    // Too small to take everything, and riding along.
    const raiders = army('r', 'bob', 0, { cavalry: 2 });
    raiders.raiding = true;
    raiders.leg = { ...state.convoys.get('convoy')!.leg };
    const raids = of(advance(DAY), 'convoy_raided').map((o) => o.at);
    expect(raids).toEqual([0, 1, 2].map((n) => n * raidPauseMinutes * MINUTE_MS));
  });
});

describe('an escort', () => {
  const ride = (o: { leg: unknown }) => o.leg;
  const slowest = [...registry.units.values()].sort((a, b) => a.mobility - b.mobility)[0]!.id;

  it('goes along at the pace of the slower of the two, and is free on arrival', () => {
    const load = convoy({ iron: 5 });
    const alone = load.leg.arrivalAt;
    const guard = army('e', 'alice', 1, { [slowest]: 50 });
    escortConvoy(ctx, state, guard, load, 0);
    expect(load.leg.arrivalAt).toBeGreaterThan(alone);
    expect(ride(guard)).toEqual(ride(load));
    const { arrivalAt } = load.leg;
    expect(of(advance(DAY), 'convoy_arrived')).toMatchObject([{ at: arrivalAt }]);
    expect(guard).toMatchObject({ escorting: null, leg: { destination: { x: 24, y: 0 } } });
  });

  it('catches up first if it is further away', () => {
    const load = convoy({ iron: 5 });
    const guard = army('e', 'alice', 12, { cavalry: 5 }, 3);
    escortConvoy(ctx, state, guard, load, 0);
    expect(ride(guard)).not.toEqual(ride(load));
    while (state.convoys.has('convoy') && state.now < DAY && !goesAlong(guard, load)) {
      advance(state.now + 10 * MINUTE_MS);
    }
    expect(goesAlong(guard, load)).toBe(true);
  });

  it('fights raiders before they reach the convoy, and then goes after it', () => {
    const load = convoy({ iron: 50 });
    const raiders = army('r', 'bob', 12, { cavalry: 3 });
    raiders.raiding = true;
    const guard = army('e', 'alice', 0, { cavalry: 200 });
    escortConvoy(ctx, state, guard, load, 0);
    const log = advance(DAY);
    expect(of(log, 'battle_started')).toHaveLength(1);
    expect(of(log, 'convoy_raided')).toEqual([]);
    expect(of(log, 'convoy_arrived')).toHaveLength(1);
    expect(state.armies.has('r')).toBe(false);
    // It did not stay where it had fought.
    expect(guard.leg.destination.x).toBeGreaterThan(12);
  });

  it('lets the convoy go on at its own speed when it gets another order', () => {
    const load = convoy({ iron: 5 });
    const alone = load.leg.arrivalAt;
    const guard = army('e', 'alice', 0, { [slowest]: 50 });
    escortConvoy(ctx, state, guard, load, 0);
    expect(load.leg.arrivalAt).toBeGreaterThan(alone);
    changeCourse(ctx, state, guard, 0, { leg: standingAt({ x: 0, y: 0 }, 0) });
    expect(guard.escorting).toBeNull();
    expect(load.leg.arrivalAt).toBe(alone);
  });

  it('turns with a convoy that has lost its store', () => {
    const load = convoy({ iron: 5 });
    const guard = army('e', 'alice', 0, { infantry: 50 });
    escortConvoy(ctx, state, guard, load, 0);
    advance(HOUR_MS);
    state.buildings.delete('home');
    building('other', 'alice', 0, 'warehouse', 8);
    advance(HOUR_MS + 1);
    expect(load.destinationId).toBe('other');
    expect(ride(guard)).toEqual(ride(load));
  });
});

describe('over land', () => {
  const { strandedWaitMinutes } = registry.config.convoy;
  const recheck = strandedWaitMinutes * MINUTE_MS;
  /** A map two rows high from x = 0 to 29, with water where `isWater` says. */
  const land = (isWater: (x: number, y: number) => boolean) => {
    ctx.route = new Router(buildTravelGrid(30, 5, (x, y) => !isWater(x, y))).find;
  };

  it('takes longer round water, and its escort goes the same way', () => {
    land((x, y) => x === 12 && y < 4);
    building('home', 'alice', 24.5, 'warehouse', 0.5);
    const load = convoy({ iron: 5 }, { leg: standingAt({ x: 0.5, y: 0.5 }, 0) });
    load.leg = convoyLeg(ctx, state, 'alice', { x: 0.5, y: 0.5 }, { x: 24.5, y: 0.5 }, 0);
    expect(load.leg.via?.length).toBeGreaterThan(0);
    expect(load.leg.arrivalAt).toBeGreaterThan((24 / speed) * HOUR_MS);
    const guard = army('guard', 'alice', 0.5, { cavalry: 10 }, 0.5);
    escortConvoy(ctx, state, guard, load, 0);
    expect(guard.leg).toEqual(load.leg);
    expect(goesAlong(guard, load)).toBe(true);
  });

  it('goes as far as it can where there is no way, waits, and looks once more', () => {
    land((x) => x === 12);
    building('home', 'alice', 24.5, 'warehouse', 0.5);
    const load = convoy({ iron: 5 }, { leg: standingAt({ x: 0.5, y: 0.5 }, 0) });
    load.leg = convoyLeg(ctx, state, 'alice', { x: 0.5, y: 0.5 }, { x: 24.5, y: 0.5 }, 0);
    const there = load.leg.arrivalAt;
    expect(load.leg.destination).toEqual({ x: 11.5, y: 0.5 });

    expect(advance(there + recheck - 1)).toEqual([]);
    expect(load.leg.destination).toEqual({ x: 11.5, y: 0.5 });

    // The water is gone by then: it goes on.
    land(() => false);
    const log = advance(there + recheck + DAY);
    expect(of(log, 'convoy_turned_back')).toEqual([]);
    expect(of(log, 'convoy_arrived')).toMatchObject([
      { at: there + recheck + (13 / speed) * HOUR_MS, buildingId: 'home' },
    ]);
  });

  /** A convoy from a store at (0.5, 0.5) that finds water at x = 12. */
  const stranded = () => {
    land((x) => x === 12);
    building('from', 'alice', 0.5, 'warehouse', 0.5);
    building('home', 'alice', 24.5, 'warehouse', 0.5);
    const load = convoy({ iron: 5 }, { originId: 'from' });
    load.leg = convoyLeg(ctx, state, 'alice', { x: 0.5, y: 0.5 }, { x: 24.5, y: 0.5 }, 0);
    return load;
  };

  it('turns back to where it came from after waiting', () => {
    const load = stranded();
    const there = load.leg.arrivalAt;
    const log = advance(there + recheck + DAY);
    expect(of(log, 'convoy_turned_back')).toMatchObject([
      { at: there + recheck, buildingId: 'from' },
    ]);
    expect(of(log, 'convoy_arrived')).toMatchObject([{ buildingId: 'from' }]);
  });

  it('turns to the nearest store it can reach if where it came from is gone', () => {
    const load = stranded();
    // Closer in a straight line, but over the water.
    building('over', 'alice', 13.5, 'warehouse', 0.5);
    building('near', 'alice', 6.5, 'warehouse', 0.5);
    state.buildings.delete('from');
    const log = advance(load.leg.arrivalAt + recheck);
    expect(of(log, 'convoy_turned_back')).toMatchObject([{ buildingId: 'near' }]);
  });
});
