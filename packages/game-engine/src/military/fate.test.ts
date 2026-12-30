import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { chooseTrophy, nameBattle, roundLuck } from './fate';

const registry = loadDefaultDefinitions();
const seeds = Array.from({ length: 300 }, (_, i) => i);

describe('the fate of a battle', () => {
  it('gives it a complete and usually different name', () => {
    const names = seeds.map((seed) => nameBattle(registry.battleNames, seed));
    expect(names.filter((name) => /[{}]/.test(name))).toEqual([]);
    expect(new Set(names).size).toBeGreaterThan(200);
    expect(nameBattle(registry.battleNames, 7)).toBe(names[7]);
  });

  it('awards every kind of trophy sooner or later', () => {
    const kinds = new Set(seeds.map((seed) => chooseTrophy(registry, seed)));
    expect([...kinds].sort()).toEqual([...registry.trophies.keys()].sort());
  });

  it('differs by round, and repeats exactly', () => {
    expect(roundLuck(5, 1)()).toBe(roundLuck(5, 1)());
    expect(roundLuck(5, 1)()).not.toBe(roundLuck(5, 2)());
  });
});
