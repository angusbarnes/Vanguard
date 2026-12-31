import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { unmetRequirement } from '../buildings/requirements';
import { produce, productionProfile } from './production';
import { feedHouseholds, foodDemand, type Household } from './population';

const registry = loadDefaultDefinitions();
const rules = registry.config.population;

const house = (id: string, population: number, damaged = false): Household => ({
  id,
  population,
  capacity: 50,
  damaged,
});

/** People in each house after eating. */
const after = (houses: Household[], food: number) => [
  ...feedHouseholds(rules, houses, food).people.values(),
];

describe('people and their food', () => {
  it('fill a house that is fed, ten at a time', () => {
    expect(after([house('a', 0)], 100)).toEqual([10]);
    expect(after([house('a', 45)], 100)).toEqual([50]);
    expect(foodDemand(rules, [house('a', 0), house('b', 45), house('c', 50)])).toBe(1 + 5 + 5);
    expect(feedHouseholds(rules, [house('a', 50)], 100).eaten).toBe(5);
  });

  it('leave a starving house, ten at a time', () => {
    expect(after([house('a', 50)], 0)).toEqual([40]);
    expect(after([house('a', 5)], 0)).toEqual([0]);
    // Food for 40 of them: the rest goes.
    expect(after([house('a', 50)], 4)).toEqual([40]);
  });

  it('serve the first houses first when there is not enough', () => {
    const meal = feedHouseholds(rules, [house('old', 50), house('new', 50)], 7);
    expect([...meal.people.values()]).toEqual([50, 40]);
    expect(meal.eaten).toBe(7);
  });

  it('do not move into a damaged house, but stay in it while fed', () => {
    expect(after([house('a', 20, true)], 100)).toEqual([20]);
    expect(after([house('a', 20, true)], 0)).toEqual([10]);
  });
});

describe('a farm', () => {
  const farm = registry.buildings.get('farm')!;

  it('grows food without a deposit', () => {
    expect(productionProfile(registry, farm, null)).toEqual({
      assetId: 'food',
      ratePerHour: 20,
      capacity: 240,
    });
    const grown = produce(registry, farm, null, [], {
      stored: 0,
      lastProductionAt: 0,
      now: 3 * 3_600_000,
    });
    expect(grown?.produced).toBe(60);
  });
});

describe('what a building requires', () => {
  const standing = (buildings: { type: string; finished?: boolean; population?: number }[]) => ({
    research: new Set<string>(),
    buildings: buildings.map((b) => ({ finished: true, population: 0, ...b })),
  });
  const requirement = (id: string, buildings: Parameters<typeof standing>[0]) =>
    unmetRequirement(registry, registry.buildings.get(id)!, standing(buildings))?.code ?? null;

  it('asks for a finished farm before houses', () => {
    expect(requirement('house', [])).toBe('BUILDING_REQUIRED');
    expect(requirement('house', [{ type: 'farm', finished: false }])).toBe('BUILDING_REQUIRED');
    expect(requirement('house', [{ type: 'farm' }])).toBeNull();
  });

  it("asks for 100 people of its own for every builders' hut", () => {
    const people = { type: 'house', population: 150 };
    expect(requirement('builders_hut', [{ type: 'house', population: 99 }])).toBe(
      'PEOPLE_REQUIRED',
    );
    expect(requirement('builders_hut', [people])).toBeNull();
    expect(requirement('builders_hut', [people, { type: 'builders_hut' }])).toBe('PEOPLE_REQUIRED');
  });
});
