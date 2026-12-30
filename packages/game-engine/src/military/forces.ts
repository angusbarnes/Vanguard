import type { DefinitionRegistry } from '../definitions/registry';
import { unitTotal, type UnitCounts } from './combat';

/** What a stored round tells about the size of the two sides. */
export interface RoundRecord {
  /** Units lost in it, by army. */
  losses: Readonly<Record<string, UnitCounts>>;
  /** Units left on side 1 and side 2 afterwards. */
  left: readonly [number, number];
}

/**
 * The most units each side had in a battle at one time (spec 14.7).
 *
 * Adding up what every army brought in would be wrong: soldiers who arrive one
 * by one, each after the last has died, never stood there together. Those who
 * fought a round are those left after it and those lost in it.
 */
export function largestForces(
  rounds: readonly RoundRecord[],
  sideOf: (armyId: string) => 1 | 2 | undefined,
): [number, number] {
  const largest: [number, number] = [0, 0];
  for (const { losses, left } of rounds) {
    const present: [number, number] = [...left];
    for (const [armyId, units] of Object.entries(losses)) {
      const side = sideOf(armyId);
      if (side) present[side - 1] = (present[side - 1] ?? 0) + unitTotal(units);
    }
    largest[0] = Math.max(largest[0], present[0]);
    largest[1] = Math.max(largest[1], present[1]);
  }
  return largest;
}

/** Whether a battle was large enough for a trophy, so that nobody collects them with single soldiers. */
export const earnsTrophy = (
  registry: DefinitionRegistry,
  forces: readonly [number, number],
): boolean => Math.min(...forces) >= registry.config.battle.trophyMinimumForce;

/** The number of a new army. Numbers are only names, so those of disbanded armies are used again. */
export function lowestFreeNumber(taken: readonly number[]): number {
  const used = new Set(taken);
  let n = 1;
  while (used.has(n)) n++;
  return n;
}
