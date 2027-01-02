import { beforeEach, describe, expect, it } from 'vitest';
import { HOUR_MS, MINUTE_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { luckBetween, resolveRound, retreatLosses, unitTotal } from './combat';
import { distanceBetween, positionAt, standingAt, travelTime, type MapPoint } from './movement';
import {
  advanceMilitary,
  marchLeg,
  sendToBuilding,
  changeCourse,
  newArmy,
  nextMilitaryMoment,
  pursue,
  type ArmyState,
  type MilitaryOccurrence,
  type MilitaryState,
  type SimulationContext,
} from './simulation';

import { Router } from '../world/router';
import { buildTravelGrid } from '../world/tile-search';

const registry = loadDefaultDefinitions();
const { battle: config } = registry.config;

let state: MilitaryState;
let ids: number;
let ctx: SimulationContext;
/** Every blow has its average strength. */
const AVERAGE = () => Math.sqrt(1 / 3);

beforeEach(() => {
  ids = 0;
  ctx = {
    registry,
    newId: () => `battle-${++ids}`,
    newSeed: () => ids,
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

function army(
  id: string,
  ownerId: string,
  x: number,
  y: number,
  units: Record<string, number>,
): ArmyState {
  const created = newArmy({ id, ownerId, units, leg: standingAt({ x, y }, 0), supplies: full() });
  state.armies.set(id, created);
  return created;
}
const move = (a: ArmyState, to: MapPoint, now: number, speed = 7) => {
  const start = positionAt(a.leg, now);
  changeCourse(ctx, state, a, now, {
    leg: {
      start,
      destination: to,
      departureAt: now,
      arrivalAt: now + travelTime(distanceBetween(start, to), speed),
    },
  });
};
const advance = (until: number) => advanceMilitary(ctx, state, until);
const types = (log: MilitaryOccurrence[]) => log.map((o) => o.type);
const only = () => [...state.battles.values()][0]!;
const DAY = 24 * HOUR_MS;
/** Wagons that never run empty. */
const full = () => ({ ammunition: 1e6, fuel: 1e6, shells: 1e6 });

describe('a round', () => {
  const one = (units: Record<string, number>, fighting = true) => [{ units, wounds: {}, fighting }];

  it('costs both sides units according to attack, health and defence', () => {
    const [a, b] = resolveRound(registry, one({ infantry: 300 }), one({ tank: 10 }), AVERAGE);
    // 300 × 1 against armour × 0.1 = 30 damage, × 10/35 for the defence of tanks: 9 of one's 60.
    expect(b[0]).toEqual({ losses: {}, wounds: { tank: expect.closeTo(8.57, 1) } });
    // 10 × 24 against soldiers × 0.1 = 24 damage, × 10/15 for infantry: 16, of 10 health each.
    expect(a[0]).toEqual({ losses: { infantry: 1 }, wounds: { infantry: expect.closeTo(6, 9) } });
  });

  it('spreads damage over armies and types by health', () => {
    const [a] = resolveRound(
      registry,
      [
        { units: { infantry: 100 }, wounds: {}, fighting: true },
        { units: { infantry: 300 }, wounds: {}, fighting: false },
      ],
      one({ infantry: 1500 }),
      AVERAGE,
    );
    expect(a.map((r) => r.losses.infantry)).toEqual([10, 30]);
  });

  it('lets retreating armies take damage without dealing any', () => {
    const [a, b] = resolveRound(
      registry,
      one({ infantry: 100 }, false),
      one({ infantry: 100 }),
      AVERAGE,
    );
    expect(unitTotal(a[0]!.losses)).toBeGreaterThan(0);
    expect(b[0]).toEqual({ losses: {}, wounds: {} });
  });

  it('never kills more units than there are', () => {
    const [a] = resolveRound(registry, one({ infantry: 1 }), one({ tank: 500 }), AVERAGE);
    expect(a[0]).toEqual({ losses: { infantry: 1 }, wounds: {} });
  });

  it('depends on luck between equals only', () => {
    const luck = (a: number, b: number) =>
      luckBetween(registry, one({ infantry: a }), one({ infantry: b }));
    expect(luck(100, 100)).toBe(config.luck.max);
    expect(luck(90, 100)).toBeCloseTo(0.8, 9);
    expect(luck(100, 90)).toBeCloseTo(0.8, 9);
    expect(luck(50, 100)).toBe(0);
    expect(luck(10, 100)).toBe(0);
    expect(luck(100, 0)).toBe(0);

    const lost = (a: number, b: number, random: () => number) =>
      resolveRound(registry, one({ infantry: a }), one({ infantry: b }), random)[0][0]!.losses;
    expect(lost(900, 900, () => 0)).toEqual({});
    expect(lost(900, 900, AVERAGE)).toEqual({ infantry: 24 });
    expect(lost(900, 900, () => 1)).toEqual({ infantry: 72 });
    expect(lost(1800, 900, () => 0)).toEqual(lost(1800, 900, () => 1));
  });

  it('weighs a few strong units against many weak ones', () => {
    // By numbers alone this would be a hopeless mismatch.
    expect(
      luckBetween(registry, one({ infantry: 100 }), one({ machine_gunners: 45 })),
    ).toBeGreaterThan(0.5);
  });
});

describe('retreat losses', () => {
  it('are 5%, rounded up, spread over the types', () => {
    expect(retreatLosses({ infantry: 60, tank: 40 }, 5)).toEqual({ infantry: 3, tank: 2 });
    expect(retreatLosses({ infantry: 3 }, 5)).toEqual({ infantry: 1 });
  });
  it('never take the last unit', () => {
    expect(retreatLosses({ infantry: 1 }, 5)).toEqual({});
  });
});

describe('battles', () => {
  it('start where the armies meet and stop both', () => {
    const a = army('a', 'alice', 0, 0, { infantry: 20 });
    // It has been there for longer, so it is side 1.
    army('b', 'bob', 10, 0, { infantry: 10 }).leg = standingAt({ x: 10, y: 0 }, -1);
    move(a, { x: 20, y: 0 }, 0);
    expect(nextMilitaryMoment(ctx, state)).toBeCloseTo((8 / 7) * HOUR_MS, -1);
    const log = advance(2 * HOUR_MS);
    expect(log[0]).toMatchObject({ type: 'battle_started', armyIds: ['b', 'a'] });
    expect(only().location.x).toBeCloseTo(9, 3);
    expect(positionAt(a.leg, DAY).x).toBeCloseTo(8, 3);
  });

  it('last hours, end with a winner and are the same however often time advances', () => {
    const fight = (steps: number) => {
      state.armies.clear();
      state.battles.clear();
      state.now = 0;
      army('a', 'alice', 0, 0, { infantry: 40 });
      army('b', 'bob', 1, 0, { infantry: 20 });
      const log: MilitaryOccurrence[] = [];
      for (let i = 1; i <= steps; i++) log.push(...advance((DAY * i) / steps));
      return log.map((o) => ({ ...o, battleId: '' }));
    };
    const once = fight(1);
    expect(fight(977)).toEqual(once);
    const end = once.at(-1)!;
    expect(end).toMatchObject({ type: 'battle_ended', winner: 1 });
    expect(end.at).toBeGreaterThan(HOUR_MS);
    expect(end.at).toBeLessThan(6 * HOUR_MS);
    expect(state.armies.has('b')).toBe(false);
    expect(state.armies.get('a')!.units.infantry).toBeGreaterThan(25);
  });

  it('can go either way between equals, but not when one side is much larger', () => {
    const winners = (hers: number, his: number) =>
      Array.from({ length: 60 }, (_, seed) => {
        state.armies.clear();
        state.battles.clear();
        state.now = 0;
        ctx.newSeed = () => seed;
        army('a', 'alice', 0, 0, { infantry: hers });
        army('b', 'bob', 1, 0, { infantry: his });
        const end = advance(10 * DAY).at(-1);
        return end?.type === 'battle_ended' ? end.winner : undefined;
      });
    const even = winners(20, 20);
    expect(even.filter((w) => w === 1).length).toBeGreaterThan(15);
    expect(even.filter((w) => w === 2).length).toBeGreaterThan(15);
    expect(winners(20, 19)).toContain(2);
    expect(new Set(winners(20, 14))).toEqual(new Set([1]));
  });

  it('end without a winner when equals destroy each other', () => {
    const battle = { ...config, luck: { ...config.luck, max: 0 } };
    ctx.registry = { ...registry, config: { ...registry.config, battle } };
    army('a', 'alice', 0, 0, { infantry: 3 });
    army('b', 'bob', 1, 0, { infantry: 3 });
    expect(advance(10 * DAY).at(-1)).toMatchObject({ type: 'battle_ended', winner: null });
    expect(state.armies.size).toBe(0);
  });

  it('do not start between armies of one player', () => {
    army('a', 'alice', 0, 0, { infantry: 3 });
    army('b', 'alice', 1, 0, { infantry: 3 });
    expect(nextMilitaryMoment(ctx, state)).toBeNull();
  });
});

describe('reinforcement', () => {
  beforeEach(() => {
    army('a', 'alice', 10, 10, { infantry: 30 });
    army('b', 'bob', 11, 10, { infantry: 30 });
    advance(0);
  });
  const sideOf = (id: string) => only().participants.find((p) => p.armyId === id)?.side;

  it("puts a player's other armies on their side", () => {
    move(army('b2', 'bob', 0, 10, { infantry: 5 }), { x: 10.5, y: 10 }, 0);
    expect(types(advance(2 * HOUR_MS))).toContain('army_joined');
    expect(sideOf('b2')).toBe(sideOf('b'));
  });

  it('follows a join order, a pursuit, or else opposes the nearest army', () => {
    const at = (id: string, x: number) => army(id, id, x, 10, { infantry: 5 });
    at('carol', 9); // Next to a.
    at('dave', 8.6).joining = { battleId: only().id, side: 1 };
    at('erin', 8.6).pursuing = 'b';
    advance(0);
    expect([sideOf('carol'), sideOf('dave'), sideOf('erin')]).toEqual([
      sideOf('b'),
      1,
      sideOf('a'),
    ]);
  });
});

describe('retreat', () => {
  beforeEach(() => {
    army('a', 'alice', 10, 10, { infantry: 100 });
    army('b', 'bob', 11, 10, { infantry: 100 });
    advance(0);
  });

  it('takes an army out at the edge, with losses, and ends the battle', () => {
    const b = state.armies.get('b')!;
    move(b, { x: 40, y: 10 }, MINUTE_MS);
    const log = advance(HOUR_MS);
    expect(types(log)).toEqual(['round_fought', 'round_fought', 'army_retreated', 'battle_ended']);
    // 1.5 tiles at 7 tiles per hour.
    expect(log.at(-1)!.at).toBeCloseTo(MINUTE_MS + (1.5 / 7) * HOUR_MS, -1);
    expect(only().winner).toBe(1);
    expect(only().participants.map((p) => p.status)).toEqual(['survived', 'retreated']);
    expect(state.armies.get('a')!.units.infantry).toBe(100); // Nobody hit back.
    expect(positionAt(b.leg, DAY)).toEqual({ x: 40, y: 10 }); // It walked on.
    // The two are next to each other at the end, but no new battle starts.
    expect(state.battles.size).toBe(1);
    expect(nextMilitaryMoment(ctx, state)).toBeNull();
  });

  it('can be called off', () => {
    const b = state.armies.get('b')!;
    move(b, { x: 40, y: 10 }, MINUTE_MS);
    changeCourse(ctx, state, b, 2 * MINUTE_MS, {
      leg: standingAt(positionAt(b.leg, 2 * MINUTE_MS), 2 * MINUTE_MS),
    });
    advance(HOUR_MS);
    expect(only().completedAt).toBeNull();
    expect(only().participants.map((p) => p.status)).toEqual(['fighting', 'fighting']);
  });

  it('is only a head start: a faster pursuer begins a new battle', () => {
    const [a, b] = [state.armies.get('a')!, state.armies.get('b')!];
    move(b, { x: 60, y: 10 }, 0);
    advance(HOUR_MS);
    pursue(ctx, state, a, b, HOUR_MS);
    expect(state.battles.size).toBe(1);
    a.units = { cavalry: 50 };
    pursue(ctx, state, a, b, HOUR_MS);
    move(b, { x: 60, y: 30 }, 1.5 * HOUR_MS); // The pursuer follows this too.
    advance(DAY);
    expect(state.battles.size).toBe(2);
    expect(only().completedAt).not.toBeNull();
  });

  it('does not let a slower pursuer catch up on the way', () => {
    const [a, b] = [state.armies.get('a')!, state.armies.get('b')!];
    a.units = { tank: 20 };
    move(b, { x: 60, y: 10 }, 0);
    advance(HOUR_MS);
    pursue(ctx, state, a, b, HOUR_MS);
    expect(a.leg.destination).toEqual({ x: 60, y: 10 });
    const arrival = b.leg.arrivalAt;
    const met = advance(DAY).find((o) => o.type === 'battle_started');
    expect(met!.at).toBeGreaterThan(arrival);
  });
});

describe('allies', () => {
  it('leave each other alone after winning, and get time to part', () => {
    army('a', 'alice', 10, 10, { infantry: 50 });
    army('b', 'bob', 11, 10, { infantry: 5 });
    advance(0);
    const c = army('c', 'carol', 9, 10, { infantry: 50 });
    c.joining = { battleId: only().id, side: 1 };
    advance(DAY);
    expect(only().winner).toBe(1);
    expect(state.battles.size).toBe(1);
    expect(nextMilitaryMoment(ctx, state)).toBeNull();

    move(c, { x: 0, y: 10 }, DAY);
    advance(2 * DAY);
    expect(state.battles.size).toBe(1);
    // Whoever comes back later is a rival like any other.
    move(c, { x: 10, y: 10 }, 3 * DAY);
    advance(4 * DAY);
    expect(state.battles.size).toBe(2);
  });
});

it('survives armies that pursue each other in a circle', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id, i) =>
    army(id, id, i * 15, (i % 2) * 15, { infantry: 5 }),
  );
  pursue(ctx, state, a!, b!, 0);
  pursue(ctx, state, b!, c!, 0);
  pursue(ctx, state, c!, a!, 0);
  expect(types(advance(DAY))).toContain('battle_started');
});

it('uses the configured round length', () => {
  army('a', 'alice', 0, 0, { infantry: 50 });
  army('b', 'bob', 1, 0, { infantry: 50 });
  advance(0);
  expect(only().nextRoundAt).toBe(config.roundMinutes * MINUTE_MS);
});

describe('armies over land', () => {
  /** A map five rows high from x = 0 to 29, with water where `isWater` says. */
  const land = (isWater: (x: number, y: number) => boolean) => {
    ctx.march = new Router(buildTravelGrid(30, 5, (x, y) => !isWater(x, y))).find;
  };
  const target = (x: number) => {
    state.buildings.set('tower', {
      id: 'tower',
      ownerId: 'bob',
      type: 'warehouse',
      position: { x, y: 0.5 },
      activeFrom: 0,
      health: 100_000,
      damagedAt: null,
      units: {},
      training: null,
      defensive: false,
      nextFireAt: null,
    });
  };

  it('march round water', () => {
    land((x, y) => x === 12 && y < 4);
    const a = army('a', 'alice', 0.5, 0.5, { infantry: 100 });
    const to = { x: 24.5, y: 0.5 };
    changeCourse(ctx, state, a, 0, { leg: marchLeg(ctx, state, a, to, 0, true) });
    expect(a.leg.via?.length).toBeGreaterThan(0);
    expect(a.leg.destination).toEqual(to);
  });

  it('stop on the shore of water that they are sent into', () => {
    land((x) => x >= 12);
    const a = army('a', 'alice', 0.5, 0.5, { infantry: 100 });
    const leg = marchLeg(ctx, state, a, { x: 20.5, y: 0.5 }, 0, true);
    expect(leg.destination).toEqual({ x: 11.5, y: 0.5 });
  });

  it('give up an attack that they cannot get near, where they can get no closer', () => {
    land((x) => x === 12);
    target(24.5);
    const a = army('a', 'alice', 0.5, 0.5, { infantry: 100, engineers: 10 });
    sendToBuilding(ctx, state, a, { buildingId: 'tower', order: 'attack' }, 0);
    const log = advance(100 * DAY);
    expect(types(log)).toEqual(['order_unreachable']);
    expect(a.target).toBeNull();
    expect(a.leg.destination).toEqual({ x: 11.5, y: 0.5 });
  });
});
