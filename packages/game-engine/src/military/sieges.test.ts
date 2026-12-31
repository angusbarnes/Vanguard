import { beforeEach, describe, expect, it } from 'vitest';
import { HOUR_MS, MINUTE_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { luckBetween, resolveRound } from './combat';
import { positionAt, standingAt } from './movement';
import {
  advanceMilitary,
  changeCourse,
  marchLeg,
  newArmy,
  nextMilitaryMoment,
  sendToBuilding,
  type ArmyState,
  type BuildingState,
  type MilitaryOccurrence,
  type MilitaryState,
  type SimulationContext,
} from './simulation';

/** Armies and buildings (spec 16). Bob owns the buildings and Alice comes for them. */

const registry = loadDefaultDefinitions();
const DAY = 24 * HOUR_MS;

let state: MilitaryState;
let ctx: SimulationContext;
beforeEach(() => {
  let ids = 0;
  ctx = {
    registry,
    newId: () => `new-${++ids}`,
    newSeed: () => 7,
    terrainAt: () => undefined,
  };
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

function army(id: string, ownerId: string, x: number, y: number, units: Record<string, number>) {
  const created = newArmy({ id, ownerId, units, leg: standingAt({ x, y }, state.now) });
  created.engageableFrom = 0;
  created.supplies = { ammunition: 1e6, fuel: 1e6, shells: 1e6 };
  state.armies.set(id, created);
  return created;
}
function building(type: string, x: number, y: number, more: Partial<BuildingState> = {}) {
  const created: BuildingState = {
    id: `${type}-${x}-${y}`,
    ownerId: 'bob',
    type,
    position: { x, y },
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
const send = (a: ArmyState, b: BuildingState, order: 'attack' | 'station') =>
  sendToBuilding(ctx, state, a, { buildingId: b.id, order }, state.now);
const walk = (a: ArmyState, x: number, y: number) =>
  changeCourse(ctx, state, a, state.now, { leg: marchLeg(ctx, state, a, { x, y }, state.now) });
const advance = (until: number) => advanceMilitary(ctx, state, until);
const types = (log: MilitaryOccurrence[]) => log.map((o) => o.type);
const find = <T extends MilitaryOccurrence['type']>(log: MilitaryOccurrence[], type: T) =>
  log.find((o): o is Extract<MilitaryOccurrence, { type: T }> => o.type === type);

describe('an attack on a building', () => {
  it('starts in range and strikes at fixed times until the building falls', () => {
    const mine = building('mine', 10, 0);
    const a = army('a', 'alice', 0, 0, { tank: 10 });
    send(a, mine, 'attack');
    expect(a.leg.destination).toEqual({ x: 9, y: 0 });
    const { arrivalAt } = a.leg;
    const log = advance(DAY);
    // 20 a strike against 100.
    expect(types(log)).toEqual([
      'siege_started',
      ...Array<string>(4).fill('building_damaged'),
      'building_destroyed',
    ]);
    expect(log.map((o) => o.at - arrivalAt)).toEqual(
      [0, 5, 10, 15, 20, 25].map((m) => m * MINUTE_MS),
    );
    expect(find(log, 'building_damaged')).toMatchObject({ health: 80 });
    expect(mine.damagedAt).toBe(arrivalAt + 5 * MINUTE_MS);
    expect(state.buildings.size).toBe(0);
    expect(a).toMatchObject({ target: null, nextStrikeAt: null });
    expect(nextMilitaryMoment(ctx, state)).toBeNull();
  });

  it('is the same however often time advances', () => {
    const run = (steps: number) => {
      state.armies.clear();
      state.battles.clear();
      state.buildings.clear();
      state.now = 0;
      let ids = 0;
      ctx.newId = () => `new-${++ids}`;
      const outpost = building('outpost', 10, 0, {
        units: { infantry: 15 },
        training: { completesAt: 3 * HOUR_MS, units: { infantry: 4 } },
        defensive: true,
      });
      send(army('a', 'alice', 0, 0, { infantry: 60 }), outpost, 'attack');
      const log: MilitaryOccurrence[] = [];
      for (let i = 1; i <= steps; i++) log.push(...advance((DAY * i) / steps));
      return log;
    };
    const once = run(1);
    expect(types(once)).toContain('building_destroyed');
    expect(run(911)).toEqual(once);
  });

  it('is given up by an army that cannot do any damage', () => {
    const mine = building('mine', 5, 0);
    const a = army('a', 'alice', 4, 0, { infantry: 3 });
    send(a, mine, 'attack');
    expect(types(advance(HOUR_MS))).toEqual(['siege_abandoned']);
    expect(mine.health).toBe(100);
    expect(a.target).toBeNull();
  });

  it('ends when the army gets another order, and when the building is gone', () => {
    const mine = building('mine', 5, 0);
    const a = army('a', 'alice', 4, 0, { infantry: 40 });
    const late = army('late', 'alice', 60, 0, { infantry: 40 });
    send(a, mine, 'attack');
    send(late, mine, 'attack');
    advance(7 * MINUTE_MS);
    expect(mine.health).toBe(90);
    walk(a, 4, 3);
    advance(HOUR_MS);
    expect(mine.health).toBe(90);
    send(a, mine, 'attack');
    advance(5 * HOUR_MS);
    expect(state.buildings.size).toBe(0);
    expect(late.target).toBeNull();
    expect(late.leg.destination.x).toBeCloseTo(6);
  });

  it('captures half of the equipment that waits there, but no soldiers', () => {
    const factory = building('factory', 5, 0, {
      units: { tank: 5 },
      training: { completesAt: MINUTE_MS, units: { tank: 2 } },
    });
    const a = army('a', 'alice', 4, 0, { tank: 40 });
    send(a, factory, 'attack');
    const log = advance(HOUR_MS);
    expect(types(log)).not.toContain('guards_deployed'); // Nobody drives them.
    expect(find(log, 'building_destroyed')?.captured).toEqual({ tank: 3 });
    expect(a.units).toEqual({ tank: 43 });
  });

  it('does not capture what was unfinished when the damage came', () => {
    const factory = building('factory', 5, 0, {
      training: { completesAt: 6 * MINUTE_MS, units: { tank: 2 } },
    });
    const a = army('a', 'alice', 4, 0, { tank: 40 });
    send(a, factory, 'attack');
    expect(find(advance(HOUR_MS), 'building_destroyed')?.captured).toEqual({});
  });

  it('ends the truce of the attacker', () => {
    const mine = building('mine', 5, 0);
    const a = army('a', 'alice', 4, 0, { infantry: 40 });
    a.engageableFrom = HOUR_MS;
    army('b', 'bob', 5, 1, { infantry: 5 });
    send(a, mine, 'attack');
    expect(types(advance(0))).toEqual(['siege_started', 'battle_started']);
  });
});

describe('guards', () => {
  it('come out when their building is attacked, and the attack goes on if they lose', () => {
    const outpost = building('outpost', 5, 0, { units: { infantry: 10 } });
    const a = army('a', 'alice', 4, 0, { infantry: 60 });
    send(a, outpost, 'attack');
    const log = advance(DAY);
    expect(types(log).slice(0, 3)).toEqual(['siege_started', 'guards_deployed', 'battle_started']);
    expect(find(log, 'guards_deployed')).toMatchObject({ units: { infantry: 10 } });
    const fallen = find(log, 'battle_ended')!;
    const resumed = log.filter((o) => o.type === 'siege_started');
    expect(resumed.map((o) => o.at)).toEqual([0, fallen.at]);
    // No strike lands during the battle.
    expect(find(log, 'building_damaged')!.at).toBe(fallen.at + 5 * MINUTE_MS);
    expect(types(log).at(-1)).toBe('building_destroyed');
  });

  it('go back inside after a victory', () => {
    const capital = building('capital', 5, 0, { units: { infantry: 60 } });
    // Enough to scratch a fortification.
    send(army('a', 'alice', 4, 0, { infantry: 20 }), capital, 'attack');
    const log = advance(DAY);
    expect(types(log).at(-1)).toBe('army_stationed');
    expect(capital).toMatchObject({ health: 1000, damagedAt: null });
    expect(capital.units.infantry).toBeGreaterThan(40);
    expect(state.armies.size).toBe(0);
  });

  it('come out when they arrive during a siege', () => {
    const outpost = building('outpost', 5, 0);
    send(army('a', 'alice', 4, 0, { infantry: 40 }), outpost, 'attack');
    advance(7 * MINUTE_MS);
    outpost.units = { cavalry: 5 };
    const log = advance(10 * MINUTE_MS);
    expect(types(log)).toEqual(['guards_deployed', 'battle_started']);
    expect(outpost.health).toBe(140);
  });

  it('stay inside without an attack or the defensive setting', () => {
    building('outpost', 5, 0, { units: { infantry: 10 } });
    army('a', 'alice', 4, 0, { infantry: 5 });
    expect(nextMilitaryMoment(ctx, state)).toBeNull();
  });
});

describe('the defensive setting', () => {
  const guarded = (more: Partial<BuildingState> = {}) =>
    building('outpost', 10, 0, { units: { infantry: 30 }, defensive: true, ...more });

  it('sends everyone out at an enemy who comes within two tiles', () => {
    const outpost = guarded();
    walk(army('a', 'alice', 0, 1, { infantry: 5 }), 20, 1);
    const log = advance(DAY);
    expect(types(log).slice(0, 2)).toEqual(['guards_deployed', 'battle_started']);
    // It passes one tile away, so it is noticed √3 tiles before that. The battle is halfway.
    const { location } = [...state.battles.values()][0]!;
    expect(location.x).toBeCloseTo(10 - Math.sqrt(3) / 2, 2);
    expect(location.y).toBeCloseTo(0.5, 2);
    expect(types(log).slice(-2)).toEqual(['battle_ended', 'army_stationed']);
    expect(outpost.units.infantry).toBeGreaterThan(25);
  });

  it('ignores those who pass outside, own armies, and buildings with nobody inside', () => {
    guarded();
    building('barracks', 10, 10, { defensive: true });
    walk(army('a', 'alice', 0, 2.1, { infantry: 5 }), 20, 2.1);
    walk(army('b', 'bob', 0, -4, { infantry: 5 }), 10, 0);
    walk(army('c', 'alice', 0, 10, { infantry: 5 }), 20, 10);
    expect(advance(DAY)).toEqual([]);
  });

  it('works from the moment it is switched on, and as soon as soldiers are trained', () => {
    const outpost = guarded({ defensive: false, units: {} });
    outpost.training = { completesAt: 3 * HOUR_MS, units: { infantry: 30 } };
    army('a', 'alice', 9, 0, { infantry: 5 });
    advance(HOUR_MS);
    outpost.defensive = true;
    expect(nextMilitaryMoment(ctx, state)).toBe(3 * HOUR_MS);
    advance(2 * HOUR_MS);
    outpost.units = { infantry: 10 };
    // Not at the moment the enemy came, which is in the past.
    expect(nextMilitaryMoment(ctx, state)).toBe(2 * HOUR_MS);
  });

  it('respects a truce', () => {
    guarded();
    army('a', 'alice', 9, 0, { infantry: 5 }).engageableFrom = HOUR_MS;
    expect(find(advance(DAY), 'guards_deployed')?.at).toBe(HOUR_MS);
  });

  it('helps an army that is fighting nearby, and leaves allies alone afterwards', () => {
    army('b', 'bob', 11, 0, { infantry: 20 });
    const c = army('c', 'carol', 11.5, 0.5, { infantry: 20 });
    army('a', 'alice', 11, 1, { infantry: 20 });
    // Carol fights beside Bob.
    c.joining = null;
    c.engageableFrom = 1;
    advance(0);
    const [battle] = [...state.battles.values()];
    c.joining = {
      battleId: battle!.id,
      side: battle!.participants.find((p) => p.ownerId === 'bob')!.side,
    };
    advance(2);
    const outpost = guarded();
    const log = advance(DAY);
    expect(find(log, 'guards_deployed')).toMatchObject({ enemyArmyId: 'a' });
    expect(types(log).filter((x) => x === 'guards_deployed')).toHaveLength(1);
    expect(find(log, 'battle_ended')).toBeDefined();
    expect(state.armies.has('c')).toBe(true);
    expect(outpost.units.infantry).toBeGreaterThan(20);
    expect(nextMilitaryMoment(ctx, state)).toBeNull();
    // Whoever comes back later is an enemy like any other.
    walk(c, 20, 0);
    advance(2 * DAY);
    walk(c, 10, -20);
    advance(4 * DAY);
    walk(c, 10, -1);
    expect(types(advance(6 * DAY))).toContain('guards_deployed');
  });
});

describe('stationing', () => {
  it('puts an army inside at the moment it arrives', () => {
    const outpost = building('outpost', 10, 0, { ownerId: 'alice', units: { infantry: 2 } });
    const a = army('a', 'alice', 0, 0, { infantry: 5, tank: 1 });
    send(a, outpost, 'station');
    const { arrivalAt } = a.leg;
    expect(advance(DAY)).toEqual([
      {
        type: 'army_stationed',
        at: arrivalAt,
        armyId: 'a',
        buildingId: outpost.id,
        units: { infantry: 5, tank: 1 },
      },
    ]);
    expect(outpost.units).toEqual({ infantry: 7, tank: 1 });
    expect(state.armies.size).toBe(0);
  });

  it('goes on after a battle that is won on the way', () => {
    const outpost = building('outpost', 20, 0, { ownerId: 'alice' });
    send(army('a', 'alice', 0, 0, { infantry: 40 }), outpost, 'station');
    army('b', 'bob', 10, 0, { infantry: 5 });
    const log = advance(DAY);
    expect(types(log)).toContain('battle_ended');
    expect(types(log).at(-1)).toBe('army_stationed');
  });

  it('is a way out of a battle', () => {
    const outpost = building('outpost', 20, 0, { ownerId: 'alice' });
    const a = army('a', 'alice', 10, 0, { infantry: 40 });
    army('b', 'bob', 11, 0, { infantry: 80 });
    advance(0);
    send(a, outpost, 'station');
    const log = advance(DAY);
    expect(types(log)).toContain('army_retreated');
    expect(types(log).at(-1)).toBe('army_stationed');
    expect(outpost.units.infantry).toBeGreaterThan(25);
  });

  it('waits outside if the building is unfinished, no garrison or gone', () => {
    const unfinished = building('outpost', 10, 0, { ownerId: 'alice', activeFrom: DAY });
    const gone = building('outpost', 10, 10, { ownerId: 'alice' });
    const a = army('a', 'alice', 0, 0, { infantry: 5 });
    const b = army('b', 'alice', 0, 10, { infantry: 5 });
    send(a, unfinished, 'station');
    send(b, gone, 'station');
    state.buildings.delete(gone.id);
    expect(advance(DAY - 1)).toEqual([]);
    expect([a.target, b.target]).toEqual([null, null]);
    expect(positionAt(b.leg, DAY)).toEqual({ x: 10, y: 10 });
  });
});

describe('near an own capital', () => {
  const line = (n: number, capital = 0) => [
    { units: { infantry: n }, wounds: {}, fighting: true, situation: { capital } },
  ];

  it('damage is divided by 1.2, and luck counts the extra strength', () => {
    const average = () => Math.sqrt(1 / 3);
    const woundsOf = (capital?: number) =>
      resolveRound(registry, line(20, capital), line(20), average)[0][0]!;
    const total = (r: ReturnType<typeof woundsOf>) =>
      (r.losses.infantry ?? 0) * 10 + (r.wounds.infantry ?? 0);
    expect(total(woundsOf(20)) * 1.2).toBeCloseTo(total(woundsOf()));
    expect(luckBetween(registry, line(20, 20), line(20))).toBeLessThan(1);
  });

  it('decides an even battle', () => {
    const fair = { ...registry.config.battle, luck: { max: 0, vanishesAt: 0.5 } };
    ctx.registry = { ...registry, config: { ...registry.config, battle: fair } };
    const winner = (more: Partial<BuildingState>) => {
      state.armies.clear();
      state.battles.clear();
      state.buildings.clear();
      state.now = 0;
      building('capital', 0, 0, more);
      building('capital', 0, 1, more); // A second one adds nothing.
      army('a', 'alice', 6, 0, { infantry: 30 });
      army('b', 'bob', 5, 0, { infantry: 30 });
      const end = advance(DAY).at(-1)!;
      const battle = [...state.battles.values()][0]!;
      return end.type === 'battle_ended' && end.winner
        ? battle.participants.find((p) => p.side === end.winner)?.ownerId
        : null;
    };
    expect(winner({})).toBe('bob');
    expect(winner({ ownerId: 'alice' })).toBe('alice');
    expect(winner({ ownerId: 'carol' })).toBeNull();
    expect(winner({ activeFrom: 2 * DAY })).toBeNull();
    expect(winner({ position: { x: -2, y: 0 } })).toBeNull();
  });
});
