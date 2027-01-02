import type { AssetAmounts, BuildingDefinition } from '@vanguard/shared';

/**
 * What the next building of a type costs a player who has `held` of them already
 * (spec 7.2). It follows from what stands now, so losing one makes the next
 * cheaper again.
 */
export function constructionCost(definition: BuildingDefinition, held: number): AssetAmounts {
  const { cost, costMultiplier = 1 } = definition.construction;
  const factor = costMultiplier ** held;
  return Object.fromEntries(
    Object.entries(cost).map(([id, n]) => [
      id,
      Math.min(Number.MAX_SAFE_INTEGER, Math.round(n * factor)),
    ]),
  );
}
