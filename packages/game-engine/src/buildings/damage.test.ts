import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { repairCost, spoilsOf, strikeDamage, workedUntil } from './damage';

const registry = loadDefaultDefinitions();
const building = (id: string) => registry.buildings.get(id)!;

describe('damage', () => {
  it('follows from siege power, rounded down', () => {
    expect(strikeDamage(registry, { infantry: 3 })).toBe(0);
    expect(strikeDamage(registry, { infantry: 7 })).toBe(1);
    expect(strikeDamage(registry, { infantry: 2, tank: 1 })).toBe(2);
    expect(strikeDamage(registry, { tank: 10 })).toBe(20);
  });

  it('does a quarter against fortifications, except from siege weapons', () => {
    expect(strikeDamage(registry, { infantry: 100 }, true)).toBe(6);
    expect(strikeDamage(registry, { engineers: 10 }, true)).toBe(15);
    expect(strikeDamage(registry, { tank: 10, anti_tank: 10 }, true)).toBe(21);
  });

  it('stops everything except capitals', () => {
    expect(workedUntil(building('mine'), null, 100)).toBe(100);
    expect(workedUntil(building('mine'), 60, 100)).toBe(60);
    expect(workedUntil(building('mine'), 60, 50)).toBe(50);
    expect(workedUntil(building('capital'), 60, 100)).toBe(100);
  });
});

describe('repair', () => {
  it('costs 80% of the price in proportion to the damage, rounded up', () => {
    expect(repairCost(registry, building('mine'), 50)).toEqual({ wood: 24, iron: 8 });
    expect(repairCost(registry, building('barracks'), 150)).toEqual({ wood: 24, iron: 8 });
    expect(repairCost(registry, building('capital'), 500)).toEqual({
      wood: 120,
      iron: 60,
      copper: 20,
      gold: 10,
    });
    expect(repairCost(registry, building('capital'), 999)).toEqual({
      wood: 1,
      iron: 1,
      copper: 1,
      gold: 1,
    });
    expect(repairCost(registry, building('mine'), 100)).toEqual({});
  });
});

it('leaves half of the goods and equipment to the destroyer, but no soldiers', () => {
  expect(spoilsOf(registry, { iron: 41, fuel: 1, tank: 3, infantry: 10, cavalry: 4 })).toEqual({
    goods: { iron: 20 },
    units: { tank: 1 },
  });
});
