import { beforeEach, describe, expect, it } from 'vitest';
import { HOUR_MS, MINUTE_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import {
  healedWounds,
  resolveRound,
  retreatPercent,
  type Combatant,
  type Situation,
} from './combat';
import { orderBombardment } from './fire';
import { standingAt } from './movement';
import {
  advanceMilitary,
  changeCourse,
  marchLeg,
  newArmy,
  type BuildingState,
  type MilitaryOccurrence,
  type MilitaryState,
  type SimulationContext,
} from './simulation';
import { supplyCapacity, supplyNeed } from './supply';

/** What makes where and how an army fights matter (spec 14). */

const registry = loadDefaultDefinitions();
const DAY = 24 * HOUR_MS;
const average = () => Math.sqrt(1 / 3);

const side = (units: Record<string, number>, situation: Situation = {}): Combatant[] => [
  { units, wounds: {}, fighting: true, situation },
];
/** Health lost by the first side in one round. */
function hurt(defender: Combatant[], attacker: Combatant[]): number {
  const [[result]] = resolveRound(registry, defender, attacker, average);
  return Object.entries(defender[0]!.units).reduce((sum, [id]) => {
    const health = registry.units.get(id)!.health;
    return sum + (result!.losses[id] ?? 0) * health + (result!.wounds[id] ?? 0);
  }, 0);
}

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

const full = () => ({ ammunition: 1e6, fuel: 1e6, shells: 1e6 });
const empty = () => ({ ammunition: 0, fuel: 0, shells: 0 });
function army(id: string, ownerId: string, x: number, units: Record<string, number>) {
  const created = newArmy({ id, ownerId, units, leg: standingAt({ x, y: 0 }, 0) });
  created.supplies = full();
  state.armies.set(id, created);
  return created;
}
function building(type: string, x: number, more: Partial<BuildingState> = {}) {
  const created: BuildingState = {
    id: `${type}-${x}`,
    ownerId: 'bob',
    type,
    position: { x, y: 0 },
    activeFrom: 0,
    health: registry.buildings.get(type)!.health,
    damagedAt: null,
    units: {},
    training: null,
    defensive: false,
    nextFireAt: null,
    ...more,
  };
  state.buildings.set(created.id, created);
  return created;
}
const advance = (until: number) => advanceMilitary(ctx, state, until);
const all = <T extends MilitaryOccurrence['type']>(log: MilitaryOccurrence[], type: T) =>
  log.filter((o): o is Extract<MilitaryOccurrence, { type: T }> => o.type === type);

describe('the line', () => {
  const screened = { infantry: 20, field_artillery: 5 };
  const toArtillery = (attacker: Record<string, number>, defender = screened) => {
    const [[result]] = resolveRound(registry, side(defender), side(attacker), average);
    return (result!.losses.field_artillery ?? 0) * 15 + (result!.wounds.field_artillery ?? 0);
  };

  it('screens the guns behind it', () => {
    const bare = toArtillery({ infantry: 40 }, { infantry: 0, field_artillery: 5 });
    expect(toArtillery({ infantry: 40 })).toBeLessThan(bare / 4);
  });

  it('is got round by flankers', () => {
    expect(toArtillery({ cavalry: 25 })).toBeGreaterThan(toArtillery({ infantry: 40 }) * 5);
  });
});

describe('where and how an army stands', () => {
  const attack = side({ infantry: 100 });

  it('takes less damage in terrain that suits it, and armour deals less in difficult ground', () => {
    const soft = (situation: Situation) => hurt(side({ infantry: 100 }, situation), attack);
    expect(soft({ terrain: 'forest' })).toBeCloseTo(soft({}) * 0.75);
    expect(soft({ terrain: 'mountains' })).toBeCloseTo(soft({}) * 0.65);
    const fromTanks = (situation: Situation) =>
      hurt(side({ infantry: 100 }), side({ tank: 10 }, situation));
    expect(fromTanks({ terrain: 'forest' })).toBeCloseTo(fromTanks({}) * 0.75);
  });

  it('changes what is dealt and taken with its stance', () => {
    const taken = (stance: 'assault' | 'hold') => hurt(side({ infantry: 100 }, { stance }), attack);
    const standard = hurt(side({ infantry: 100 }), attack);
    expect(taken('assault')).toBeCloseTo(standard * 1.25);
    expect(taken('hold')).toBeCloseTo(standard * 0.75);
    const dealt = (stance: 'assault' | 'hold') =>
      hurt(side({ infantry: 100 }), side({ infantry: 100 }, { stance }));
    expect(dealt('assault')).toBeCloseTo(standard * 1.25);
    expect(dealt('hold')).toBeCloseTo(standard * 0.75);
  });

  it('deals less without ammunition', () => {
    const without = side({ infantry: 100 }, { supply: { ammunition: 0, fuel: 1, shells: 1 } });
    expect(hurt(side({ infantry: 100 }), without)).toBeCloseTo(
      hurt(side({ infantry: 100 }), attack) * 0.4,
    );
  });
});

describe('breaking away', () => {
  const mob = { infantry: 40 };

  it('costs more when flankers give chase, and less with flankers of one’s own', () => {
    expect(retreatPercent(registry, mob, { infantry: 40 })).toBe(5);
    expect(retreatPercent(registry, mob, { cavalry: 8 })).toBe(10);
    expect(retreatPercent(registry, mob, { cavalry: 7 })).toBe(5);
    expect(retreatPercent(registry, { cavalry: 8 }, { cavalry: 8 })).toBe(5);
    expect(retreatPercent(registry, mob, { infantry: 40 }, 'hold')).toBe(10);
  });
});

describe('wounds', () => {
  it('heal evenly over six hours', () => {
    const at = (hours: number) =>
      healedWounds(registry, { tank: 2 }, { tank: 60 }, 0, hours * HOUR_MS).tank ?? 0;
    expect(at(0)).toBe(60);
    expect(at(3)).toBeCloseTo(30);
    expect(at(6)).toBe(0);
  });
});

describe('digging in', () => {
  const fight = (arrivedAt: number) => {
    const defender = army('b', 'bob', 1, { infantry: 30 });
    defender.leg = standingAt({ x: 1, y: 0 }, arrivedAt);
    advance(2 * HOUR_MS);
    const attacker = army('a', 'alice', 5, { infantry: 30 });
    changeCourse(ctx, state, attacker, state.now, {
      leg: marchLeg(ctx, state, attacker, { x: 1, y: 0 }, state.now),
    });
    advance(DAY);
    return [...state.battles.values()][0]!.participants.find((p) => p.armyId === 'b')!;
  };

  it('takes an hour of standing still', () => {
    expect(fight(0).dugIn).toBe(true);
  });

  it('has not happened to one that only just arrived', () => {
    expect(fight(2 * HOUR_MS).dugIn).toBe(false);
  });
});

describe('supplies', () => {
  it('are needed per round in proportion to the army, and loaded for 24', () => {
    const units = { infantry: 40, tank: 10, field_artillery: 5 };
    expect(supplyNeed(registry, units)).toEqual({ ammunition: 5, fuel: 1, shells: 1 });
    expect(supplyCapacity(registry, units, 0)).toEqual({ ammunition: 120, fuel: 24, shells: 24 });
    expect(supplyCapacity(registry, units, 100).ammunition).toBe(240);
  });

  it('are loaded from the inventory beside a garrison, not out in the field', () => {
    building('outpost', 0);
    const home = army('home', 'bob', 1, { infantry: 30 });
    const away = army('away', 'bob', 5, { infantry: 30 });
    home.supplies = empty();
    away.supplies = empty();
    state.stores.set('bob', { ammunition: 100, fuel: 10, shells: 0 });
    advance(MINUTE_MS);
    expect(home.supplies).toEqual({ ammunition: 72, fuel: 0, shells: 0 });
    expect(away.supplies).toEqual(empty());
    expect(state.stores.get('bob')!.ammunition).toBe(28);
  });

  it('are loaded from warehouses first, also by those who stand around one', () => {
    building('outpost', 0);
    const store = building('warehouse', 3);
    const home = army('home', 'bob', -1, { infantry: 30 });
    const field = army('field', 'bob', 6, { infantry: 30 });
    home.supplies = empty();
    field.supplies = empty();
    state.stores.set('bob', { ammunition: 10, fuel: 0, shells: 0 });
    state.depots.set(store.id, { ammunition: 100, fuel: 0, shells: 0 });
    // The outpost is within its radius, though the army beside that is not.
    advance(MINUTE_MS);
    expect(home.supplies.ammunition + field.supplies.ammunition).toBe(110);
    expect(state.depots.get(store.id)!.ammunition).toBe(0);
    expect(state.stores.get('bob')!.ammunition).toBe(0);
  });

  it('do not come from a damaged warehouse, that of another player, or one that only stores', () => {
    building('fulfillment_centre', 1, { id: 'bulk' });
    building('warehouse', 1, { id: 'hit', damagedAt: 0 });
    building('warehouse', 2, { id: 'theirs', ownerId: 'alice' });
    const field = army('field', 'bob', 1, { infantry: 30 });
    field.supplies = empty();
    for (const id of ['hit', 'theirs', 'bulk']) {
      state.depots.set(id, { ammunition: 100, fuel: 0, shells: 0 });
    }
    advance(MINUTE_MS);
    expect(field.supplies).toEqual(empty());
  });

  it('are used up in battle, and half are taken from a beaten army', () => {
    const winner = army('a', 'alice', 0, { infantry: 60 });
    const loser = army('b', 'bob', 1, { infantry: 10 });
    winner.supplies = { ammunition: 500, fuel: 0, shells: 0 };
    loser.supplies = { ammunition: 400, fuel: 9, shells: 0 };
    const log = advance(DAY);
    const rounds = all(log, 'round_fought').length;
    expect(state.armies.has('b')).toBe(false);
    // What the loser had left after a round per round of one each, halved.
    expect(winner.supplies.ammunition).toBeGreaterThan(500 - rounds * 6 + (400 - rounds) / 2 - 6);
    expect(winner.supplies.ammunition).toBeLessThan(500 - rounds * 3 + 200);
    expect(winner.supplies.fuel).toBe(4);
  });

  it('halve the speed of vehicles when the fuel is gone', () => {
    const fuelled = army('a', 'alice', 0, { tank: 5 });
    const dry = army('c', 'alice', 0, { tank: 5 });
    dry.supplies = empty();
    const time = (a: typeof dry) => {
      const leg = marchLeg(ctx, state, a, { x: 10, y: 0 }, 0);
      return leg.arrivalAt - leg.departureAt;
    };
    expect(time(dry)).toBeCloseTo(time(fuelled) * 2, -1);
  });
});

describe('guns on buildings', () => {
  it('let a watchtower shoot at soldiers who come close, until they are gone', () => {
    const tower = building('watchtower', 0);
    army('a', 'alice', 3, { infantry: 2 });
    const log = advance(DAY);
    const volleys = all(log, 'building_fired');
    expect(volleys.map((v) => v.at).slice(0, 2)).toEqual([0, 5 * MINUTE_MS]);
    expect(state.armies.size).toBe(0);
    expect(state.changedBuildings).toContain(tower.id);
  });

  it('do nothing while the building is damaged', () => {
    building('watchtower', 0, { damagedAt: 0 });
    army('a', 'alice', 2, { infantry: 2 });
    expect(advance(DAY)).toEqual([]);
  });

  it('take the shells of a bunker from a warehouse close by', () => {
    building('bunker', 0, { units: { infantry: 1 } });
    const store = building('warehouse', -2);
    army('a', 'alice', 3, { infantry: 100 });
    state.depots.set(store.id, { ammunition: 0, fuel: 0, shells: 2 });
    state.stores.set('bob', { ammunition: 0, fuel: 0, shells: 1 });
    expect(all(advance(HOUR_MS), 'building_fired')).toHaveLength(3);
    expect(state.depots.get(store.id)!.shells).toBe(0);
  });

  it('need soldiers and shells in a bunker', () => {
    building('bunker', 0);
    const enemy = army('a', 'alice', 3, { infantry: 100 });
    state.stores.set('bob', { ammunition: 0, fuel: 0, shells: 3 });
    expect(all(advance(HOUR_MS), 'building_fired')).toHaveLength(0);
    state.buildings.get('bunker-0')!.units = { infantry: 1 };
    expect(all(advance(2 * HOUR_MS), 'building_fired')).toHaveLength(3);
    expect(state.stores.get('bob')!.shells).toBe(0);
    expect(enemy.units.infantry).toBeLessThan(100);
  });
});

describe('bombardment', () => {
  const guns = (x: number, ownerId = 'alice', id = 'a') =>
    army(id, ownerId, x, { field_artillery: 10 });

  it('marches to its range and fires until the building is gone, taking nothing', () => {
    const mine = building('mine', 10);
    const battery = guns(0);
    orderBombardment(ctx, state, battery, { kind: 'building', id: mine.id }, 0);
    expect(battery.leg.destination.x).toBeCloseTo(6);
    const log = advance(DAY);
    // 10 guns × 10 siege power × 0.25 = 25 a volley against 100.
    expect(all(log, 'building_damaged')).toHaveLength(3);
    expect(all(log, 'building_destroyed')[0]).toMatchObject({ bombarded: true, captured: {} });
    expect(battery.bombard).toBeNull();
  });

  it('brings out the garrison of a defensive building', () => {
    const outpost = building('outpost', 4, { units: { cavalry: 20 }, defensive: true });
    orderBombardment(ctx, state, guns(0), { kind: 'building', id: outpost.id }, 0);
    const log = advance(HOUR_MS);
    expect(log.map((o) => o.type).slice(0, 2)).toEqual(['building_damaged', 'guards_deployed']);
  });

  it('wears down an army that has no guns, which cannot answer', () => {
    guns(0);
    const target = army('b', 'bob', 4, { infantry: 20 });
    orderBombardment(ctx, state, state.armies.get('a')!, { kind: 'army', id: 'b' }, 0);
    const log = advance(HOUR_MS);
    expect(all(log, 'army_shelled').every((o) => o.armyId === 'b')).toBe(true);
    expect(target.units.infantry).toBeLessThan(20);
    expect(state.battles.size).toBe(0);
  });

  it('is answered by one that does, and stops without shells', () => {
    const mine = guns(0);
    guns(4, 'bob', 'b');
    mine.supplies = { ammunition: 0, fuel: 0, shells: 2 };
    orderBombardment(ctx, state, mine, { kind: 'army', id: 'b' }, 0);
    const log = advance(HOUR_MS);
    // One volley on each side: two shells are one round for ten guns.
    expect(all(log, 'army_shelled').map((o) => o.armyId)).toEqual(['b', 'a']);
  });
});
