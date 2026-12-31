import type { DefinitionRegistry } from '../definitions/registry';
import { resolveRound, subtractUnits, unitTotal, type Situation, type UnitCounts } from './combat';

/**
 * A battle fought to the end with nothing else going on: no retreats, no
 * reinforcements, no supplies running out. For testing which armies beat which.
 */

export interface DuelArmy {
  units: UnitCounts;
  situation?: Situation;
}

export interface DuelResult {
  /** 0 when both are destroyed, or neither can hurt the other. */
  winner: 0 | 1 | 2;
  rounds: number;
  survivors: [UnitCounts, UnitCounts];
}

export function duel(
  registry: DefinitionRegistry,
  first: DuelArmy,
  second: DuelArmy,
  random: () => number,
  /** Far more than any battle that is going anywhere takes. */
  maxRounds = 2000,
): DuelResult {
  let sides = [first, second].map((army) => ({
    units: army.units,
    wounds: {} as UnitCounts,
    fighting: true,
    situation: army.situation ?? {},
  }));
  let rounds = 0;
  while (rounds < maxRounds && sides.every((s) => unitTotal(s.units) > 0)) {
    const [a, b] = resolveRound(registry, [sides[0]!], [sides[1]!], random);
    sides = sides.map((side, i) => {
      const result = (i === 0 ? a : b)[0]!;
      return { ...side, units: subtractUnits(side.units, result.losses), wounds: result.wounds };
    });
    rounds++;
  }
  const [a, b] = [sides[0]!.units, sides[1]!.units];
  const winner = unitTotal(a) > 0 === unitTotal(b) > 0 ? 0 : unitTotal(a) > 0 ? 1 : 2;
  return { winner, rounds, survivors: [a, b] };
}

/**
 * Roughly what a unit costs to make, counting resources alike and taking
 * manufactured parts back to what went into them.
 */
export function unitCost(registry: DefinitionRegistry, unitId: string): number {
  const recipeFor = (id: string) =>
    [...registry.recipes.values()].find((r) => (r.outputs[id] ?? 0) > 0);
  const valueOf = (id: string): number => {
    const recipe = registry.resources.has(id) ? undefined : recipeFor(id);
    if (!recipe) return 1;
    const inputs = Object.entries(recipe.inputs).reduce((sum, [i, n]) => sum + n * valueOf(i), 0);
    return inputs / recipe.outputs[id]!;
  };
  return valueOf(unitId);
}

/** As many of each type as a budget buys, split between the types by the given shares. */
export function armyFor(
  registry: DefinitionRegistry,
  budget: number,
  shares: Readonly<Record<string, number>>,
): Record<string, number> {
  const total = Object.values(shares).reduce((sum, n) => sum + n, 0);
  return Object.fromEntries(
    Object.entries(shares).map(([id, share]) => [
      id,
      Math.round((budget * share) / total / unitCost(registry, id)),
    ]),
  );
}
