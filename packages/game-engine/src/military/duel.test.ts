import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { luckBetween, takenBy, type Situation } from './combat';
import { armyFor, duel, unitCost } from './duel';

/**
 * The counters that make the choice of units matter (spec 14.8). Armies are
 * bought with the same budget and fight with average luck, so that each pairing
 * has one outcome. `pnpm battle:sim` shows how often luck turns it round.
 */

const registry = loadDefaultDefinitions();
const BUDGET = 4000;
/** The number that makes every round's luck exactly average. */
const average = () => Math.sqrt(1 / 3);

type Shares = Record<string, number>;

/** Which of the two armies wins. */
function winner(a: Shares, b: Shares, situations: [Situation?, Situation?] = []) {
  const [first, second] = [a, b].map((shares, i) => ({
    units: armyFor(registry, BUDGET, shares),
    situation: situations[i],
  }));
  return duel(registry, first!, second!, average).winner;
}

const infantry = { infantry: 1 };
const cavalry = { cavalry: 1 };
const screenedGuns = { infantry: 1, field_artillery: 1 };
const dugIn = { dugIn: true };

describe('counters at equal cost', () => {
  it('infantry beat cavalry', () => {
    expect(winner(infantry, cavalry)).toBe(1);
  });

  it('cavalry beat guns behind a screen, by riding round it', () => {
    expect(winner(cavalry, screenedGuns)).toBe(1);
  });

  it('screened guns beat infantry', () => {
    expect(winner(screenedGuns, infantry)).toBe(1);
  });

  it('machine gunners beat infantry only when dug in', () => {
    const gunners = { machine_gunners: 1 };
    expect(winner(gunners, infantry, [dugIn])).toBe(1);
    expect(winner(gunners, infantry)).toBe(2);
  });

  it('anti-tank guns beat tanks only when dug in', () => {
    const guns = { anti_tank: 1 };
    const tanks = { tank: 1 };
    expect(winner(guns, tanks, [dugIn])).toBe(1);
    expect(winner(guns, tanks)).toBe(2);
  });
});

describe('the ground', () => {
  it('never takes away more than half the damage', () => {
    const everything = { terrain: 'mountains', dugIn: true, cover: 40, capital: 20 };
    expect(takenBy(registry, 'soft', everything, false)).toBe(0.5);
    expect(takenBy(registry, 'soft', { terrain: 'forest' }, false)).toBe(0.75);
    expect(takenBy(registry, 'armoured', { terrain: 'forest' }, false)).toBe(1);
  });

  it('gives a dug-in army less against an assault', () => {
    expect(takenBy(registry, 'soft', dugIn, false)).toBe(0.75);
    expect(takenBy(registry, 'soft', dugIn, true)).toBe(0.875);
  });

  it('counts towards how even a fight is', () => {
    const side = (situation: Situation) => [
      { units: { infantry: 20 }, wounds: {}, fighting: true, situation },
    ];
    expect(luckBetween(registry, side({ terrain: 'mountains' }), side({}))).toBeLessThan(1);
  });
});

it('prices units by everything that goes into them', () => {
  expect(unitCost(registry, 'infantry')).toBe(25);
  expect(unitCost(registry, 'machine_gunners')).toBe(55);
  expect(unitCost(registry, 'tank')).toBe(180);
});
