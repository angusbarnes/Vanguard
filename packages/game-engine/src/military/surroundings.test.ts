import { beforeEach, describe, expect, it } from 'vitest';
import { HOUR_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { damageFrom, fireOf } from './combat';
import { convoyLeg, plunderCapacity, type ConvoyState } from './convoys';
import { standingAt } from './movement';
import { recoverLosses } from './recovery';
import { asSeenByOthers, canSee } from './sight';
import {
  advanceMilitary,
  newArmy,
  type BuildingState,
  type MilitaryOccurrence,
  type MilitaryState,
  type SimulationContext,
} from './simulation';

/** What buildings do about the traffic and the wars around them (spec 8.11, 12.7, 14.13). */

const registry = loadDefaultDefinitions();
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

function building(id: string, type: string, ownerId: string, x: number, y = 0) {
  const created: BuildingState = {
    id,
    ownerId,
    type,
    position: { x: x + 0.5, y: y + 0.5 },
    activeFrom: 0,
    health: 100,
    damagedAt: null,
    units: {},
    training: null,
    defensive: false,
    nextFireAt: null,
  };
  state.buildings.set(id, created);
  return created;
}
const army = (id: string, ownerId: string, x: number, units: Record<string, number>) => {
  const created = newArmy({ id, ownerId, units, leg: standingAt({ x, y: 0.5 }, 0) });
  created.supplies = { ammunition: 1e6, fuel: 1e6, shells: 1e6 };
  state.armies.set(id, created);
  return created;
};
const of = <T extends MilitaryOccurrence['type']>(log: MilitaryOccurrence[], type: T) =>
  log.filter((o): o is Extract<MilitaryOccurrence, { type: T }> => o.type === type);

describe('a toll', () => {
  function convoy(goods: Record<string, number>, more: Partial<ConvoyState> = {}) {
    const from = building('from', 'warehouse', 'alice', 0);
    const to = building('to', 'warehouse', 'alice', 24);
    const created: ConvoyState = {
      id: 'convoy',
      ownerId: 'alice',
      leg: convoyLeg(ctx, state, 'alice', from.position, to.position, 0),
      goods,
      trophies: 0,
      destinationId: 'to',
      raidableFrom: 0,
      safeFrom: null,
      tolledBy: [],
      ...more,
    };
    state.convoys.set(created.id, created);
    return created;
  }

  it('is paid once to each player on the way', () => {
    building('one', 'customs_house', 'bob', 6, 1);
    building('two', 'customs_house', 'bob', 12, 1);
    building('three', 'customs_house', 'carol', 18, 1);
    building('own', 'customs_house', 'alice', 20, 1);
    building('far', 'customs_house', 'dave', 10, 4);
    const goods = convoy({ iron: 1000, wood: 19 }).goods;
    const log = advanceMilitary(ctx, state, DAY);
    expect(of(log, 'convoy_tolled')).toMatchObject([
      { buildingId: 'one', taken: { iron: 50 } },
      { buildingId: 'three', taken: { iron: 47 } },
    ]);
    expect(goods).toEqual({ iron: 903, wood: 19 });
    expect(of(log, 'convoy_arrived')).toHaveLength(1);
  });

  it('is not taken by a damaged one, nor from a partner in trade', () => {
    building('one', 'customs_house', 'bob', 6).damagedAt = 0;
    building('two', 'customs_house', 'carol', 12);
    convoy({ iron: 1000 }, { safeFrom: 'carol' });
    expect(of(advanceMilitary(ctx, state, DAY), 'convoy_tolled')).toEqual([]);
  });
});

it('takes a station at both ends to make convoys faster', () => {
  const from = building('from', 'warehouse', 'alice', 0).position;
  const to = building('to', 'warehouse', 'alice', 24).position;
  const hours = () => convoyLeg(ctx, state, 'alice', from, to, 0).arrivalAt / HOUR_MS;
  expect(hours()).toBe(4);
  building('a', 'railway_station', 'alice', 1);
  building('theirs', 'railway_station', 'bob', 23);
  expect(hours()).toBe(4);
  building('b', 'railway_station', 'alice', 26);
  expect(hours()).toBeCloseTo(4 / 3);
});

describe('a battle near', () => {
  const battle = { location: { x: 0, y: 0 } };
  const lose = (total: Record<string, number>, latest: Record<string, number>, who = 'alice') =>
    recoverLosses(ctx, state, battle, who, total, latest, 0);

  it('a hospital sends back a quarter of the soldiers, however slowly they fall', () => {
    const hospital = building('h', 'field_hospital', 'alice', 3);
    let first = 0;
    for (let n = 1; n <= 40; n++) {
      for (const r of lose({ infantry: n }, { infantry: 1 })) first += Number(r.first);
    }
    expect(hospital.units).toEqual({ infantry: 10 });
    expect(first).toBe(1);
    expect(lose({ infantry: 40 }, { infantry: 40 }, 'bob')).toEqual([]);
    expect(lose({ tank: 40 }, { tank: 40 })).toEqual([]);
  });

  it('a scrapyard makes iron of anybody’s vehicles, but not of rubber ones', () => {
    building('s', 'scrapyard', 'carol', 5);
    building('further', 'scrapyard', 'dave', 6);
    expect(lose({ tank: 10, infantry: 5, inflatable_tank: 50 }, { tank: 10 })).toEqual([
      { buildingId: 's', units: {}, goods: { iron: 200, copper: 50 }, first: true },
    ]);
    expect(lose({ inflatable_tank: 50 }, { inflatable_tank: 50 })).toEqual([]);
  });

  it('counts all through a real one', () => {
    const hospital = building('h', 'field_hospital', 'alice', 3);
    army('a', 'alice', 0, { infantry: 30 });
    army('b', 'bob', 1, { infantry: 60 });
    const log = advanceMilitary(ctx, state, 5 * DAY);
    expect(of(log, 'battle_ended')).toMatchObject([{ winner: 2 }]);
    expect(hospital.units).toEqual({ infantry: 7 });
    const recovered = of(log, 'round_fought').flatMap((r) => r.recovered['a'] ?? []);
    expect(recovered.reduce((n, r) => n + (r.units.infantry ?? 0), 0)).toBe(7);
  });
});

describe('a decoy', () => {
  it('looks like a tank, draws the fire of one many times over, and carries nothing', () => {
    const units = { tank: 2, inflatable_tank: 18, infantry: 5 };
    expect(asSeenByOthers(registry, units)).toEqual({ tank: 20, infantry: 5 });
    expect(plunderCapacity(ctx, { units: { inflatable_tank: 100 } })).toBe(0);

    const guns = fireOf(registry, [{ units: { anti_tank: 20 }, wounds: {}, fighting: true }]);
    const hit = (target: Record<string, number>) =>
      damageFrom(registry, guns, [{ units: target, wounds: {}, fighting: true }])[0]!;
    expect(hit({ tank: 2, inflatable_tank: 18 }).tank!).toBeLessThan(hit({ tank: 2 }).tank! / 7);
  });

  it('is seen by a radio tower that works and is close enough', () => {
    const tower = {
      id: 'r',
      type: 'radio_tower',
      x: 0,
      y: 0,
      activeFrom: 0,
      damagedAt: null as number | null,
    };
    const sees = (x: number) => canSee(registry, [tower], 'armies', { x, y: 0.5 }, 1);
    expect([12, 13].map(sees)).toEqual([true, false]);
    tower.damagedAt = 0;
    expect(sees(1)).toBe(false);
  });
});
