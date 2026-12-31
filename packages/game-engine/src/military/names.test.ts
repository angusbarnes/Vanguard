import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { armyTier, nameArmy, nameForSize, ordinal } from './names';

const registry = loadDefaultDefinitions();
const seeds = Array.from({ length: 200 }, (_, i) => i);
const rename = (name: string, size: number) => nameForSize(registry, name, size);

describe('army names', () => {
  it('follow the size of the army', () => {
    const tiers = [1, 4, 5, 15, 16, 59, 60, 249, 250, 999, 1000, 5000, 20_000, 1e9];
    expect(tiers.map((n) => armyTier(registry, n).id)).toEqual(
      [
        ['team', 'team', 'squad', 'squad', 'platoon', 'platoon', 'company', 'company'],
        ['battalion', 'battalion', 'brigade', 'division', 'corps', 'corps'],
      ].flat(),
    );
  });

  it('are complete, say the size and vary', () => {
    for (const tier of registry.armyTiers) {
      const names = seeds.map((seed) => nameArmy(registry, tier.minSize, seed, []));
      expect(names.filter((n) => /[{}]/.test(n) || !n.endsWith(` ${tier.name}`))).toEqual([]);
      expect(new Set(names).size).toBeGreaterThan(15);
    }
  });

  it('differ within one player, also after growing to the same size', () => {
    const taken: string[] = [];
    for (const seed of seeds.slice(0, 40)) {
      taken.push(nameArmy(registry, seed % 2 ? 3 : 100, seed % 5, taken));
    }
    expect(new Set(taken.map((name) => rename(name, 1000))).size).toBe(40);
  });

  it('keep their identity when the size changes', () => {
    expect(rename('75th Squad', 7)).toBe('75th Squad');
    expect(rename('75th Squad', 300)).toBe('75th Battalion');
    expect(rename('The Phoenix Company', 2)).toBe('The Phoenix Team');
  });

  it('treat names chosen by players the same', () => {
    expect(rename("Angus's Own", 300)).toBe("Angus's Own");
    expect(rename('Steamers', 300)).toBe('Steamers');
    expect(rename('death squad', 20)).toBe('death platoon');
    expect(rename('DEATH SQUAD 9', 20)).toBe('DEATH PLATOON 9');
    expect(rename('Team Rocket Squad', 20)).toBe('Team Rocket Platoon');
  });
});

it('writes ordinal numbers', () => {
  expect([1, 2, 3, 4, 10, 11, 12, 13, 21, 22, 101, 111, 112].map(ordinal).join(' ')).toBe(
    '1st 2nd 3rd 4th 10th 11th 12th 13th 21st 22nd 101st 111th 112th',
  );
});
