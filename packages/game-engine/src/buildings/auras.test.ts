import { describe, expect, it } from 'vitest';
import { HOUR_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { exhibitIncome } from '../economy/exhibits';
import { produce } from '../economy/production';
import { jobTotals } from '../economy/recipes';
import { boostAt, boostsFor, isWorking, type AuraSite } from './auras';
import { unmetRequirement } from './requirements';

/** Buildings that help those around them (spec 7.6). */

const registry = loadDefaultDefinitions();
const site = (type: string, x: number, more: Partial<AuraSite> = {}): AuraSite => ({
  id: `${type}-${x}`,
  type,
  x,
  y: 0,
  activeFrom: 0,
  damagedAt: null,
  ...more,
});
const farm = site('farm', 0);
const at = (hours: number) => hours * HOUR_MS;

describe('an aura', () => {
  const production = (target: AuraSite, others: AuraSite[], time = 0) =>
    boostAt(boostsFor(registry, target, others), 'production', time);

  it('reaches only what it is meant for, within its radius', () => {
    expect(production(farm, [site('apiary', 3)])).toBe(25);
    expect(production(farm, [site('apiary', 4)])).toBe(0);
    expect(production(site('mine', 0), [site('apiary', 1)])).toBe(0);
    expect(production(site('mine', 0), [site('clock_tower', 90)])).toBe(15);
  });

  it('adds up between types of building, but not within one', () => {
    const apiaries = [site('apiary', 1), site('apiary', 2)];
    expect(production(farm, apiaries)).toBe(25);
    expect(production(farm, [...apiaries, site('clock_tower', 50)])).toBe(40);
    // The second one still helps when the first is damaged.
    const damaged = site('apiary', 1, { damagedAt: at(1) });
    expect(production(farm, [damaged, site('apiary', 2)], at(2))).toBe(25);
    expect(production(farm, [damaged], at(2))).toBe(0);
  });

  it('counts for exactly the time in which it worked', () => {
    const grow = (others: AuraSite[], now: number) =>
      produce(
        registry,
        registry.buildings.get('farm')!,
        { deposit: null },
        [],
        { stored: 0, builtAt: 0, lastProductionAt: 0, now },
        boostsFor(registry, farm, others),
      )?.produced;
    expect(grow([], at(10))).toBe(200);
    expect(grow([site('apiary', 1)], at(10))).toBe(250);
    // Four hours of the ten.
    const some = site('apiary', 1, { activeFrom: at(2), damagedAt: at(6) });
    expect(grow([some], at(10))).toBe(220);
  });
});

it('stops without its upkeep', () => {
  const station = registry.buildings.get('power_station')!;
  const unfed = { activeFrom: 0, damagedAt: null, supplied: null };
  expect(isWorking(station, unfed, at(1))).toBe(false);
  const fed = { ...unfed, supplied: { from: at(1), until: at(3) } };
  expect([0, 1, 2, 3].map((h) => isWorking(station, fed, at(h)))).toEqual([
    false,
    true,
    true,
    false,
  ]);
  expect(isWorking(station, { ...fed, damagedAt: at(2) }, at(2))).toBe(false);
});

it('shortens a job in proportion', () => {
  const recipe = registry.recipes.get('ammunition')!;
  expect(jobTotals(recipe, 6, 50).durationMs).toBe(jobTotals(recipe, 4).durationMs);
});

it('pays for trophies up to the capacity of a museum', () => {
  const museum = registry.buildings.get('museum')!;
  expect(exhibitIncome(museum, 0)).toEqual({});
  expect(exhibitIncome(museum, 2)).toEqual({ coins: 80 });
  expect(exhibitIncome(museum, 500)).toEqual({ coins: 1200 });
});

it('limits how many there can be', () => {
  const check = (id: string, inWorld: number, own: string[]) =>
    unmetRequirement(registry, registry.buildings.get(id)!, {
      research: new Set(['horology']),
      inWorld,
      buildings: own.map((type) => ({ type, finished: false, population: 0 })),
    })?.code ?? null;
  expect(check('clock_tower', 0, [])).toBeNull();
  expect(check('clock_tower', 1, [])).toBe('LIMIT_REACHED');
  expect(check('museum', 5, [])).toBeNull();
  expect(check('museum', 5, ['museum'])).toBe('LIMIT_REACHED');
});
