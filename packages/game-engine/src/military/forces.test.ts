import { expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { earnsTrophy, largestForces, lowestFreeNumber } from './forces';

const sideOf = (armyId: string) => (armyId.startsWith('a') ? 1 : 2);
const forces = (...rounds: [Record<string, number>, [number, number]][]) =>
  largestForces(
    rounds.map(([losses, left]) => ({
      losses: Object.fromEntries(
        Object.entries(losses).map(([id, infantry]) => [id, { infantry }]),
      ),
      left,
    })),
    sideOf,
  );

it('counts those who stood in a round together', () => {
  expect(forces([{ a1: 2, b1: 1 }, [8, 4]], [{ a1: 1, b1: 4 }, [7, 0]])).toEqual([10, 5]);
});

it('counts reinforcements only with those still there', () => {
  // Five soldiers, one after another.
  const trickle = Array.from({ length: 5 }, (_, i): [Record<string, number>, [number, number]] => [
    { [`b${i}`]: 1 },
    [20, 0],
  ]);
  expect(forces(...trickle)).toEqual([20, 1]);
  // Three are left when four more arrive.
  expect(forces([{ b1: 2 }, [9, 3]], [{ b1: 1, b2: 1 }, [9, 5]])).toEqual([9, 7]);
});

it('has none without a round', () => {
  expect(forces()).toEqual([0, 0]);
});

it('gives trophies only if both sides were large enough', () => {
  const registry = loadDefaultDefinitions();
  const n = registry.config.battle.trophyMinimumForce;
  expect(earnsTrophy(registry, [n, n])).toBe(true);
  expect(earnsTrophy(registry, [100, n - 1])).toBe(false);
});

it('gives a new army the lowest number that is free', () => {
  expect(lowestFreeNumber([])).toBe(1);
  expect(lowestFreeNumber([1, 2])).toBe(3);
  expect(lowestFreeNumber([4, 1, 3])).toBe(2);
});
