import type { AssetAmounts, BuildingDefinition, Needs, RecipeDefinition } from '@vanguard/shared';
import { MINUTE_MS } from '../clock/game-clock';
import type { DefinitionRegistry } from '../definitions/registry';

/** Recipe rules (spec 11.2): manufacturing and recruitment work the same way. */

/** What a type of building can make. */
export function recipesFor(registry: DefinitionRegistry, buildingType: string): RecipeDefinition[] {
  return [...registry.recipes.values()].filter((r) => r.madeAt.includes(buildingType));
}

/** Whether a building ever holds goods to collect, as opposed to units. */
export function yieldsGoods(registry: DefinitionRegistry, definition: BuildingDefinition): boolean {
  return (
    definition.production !== null ||
    definition.toll !== undefined ||
    definition.recovers?.gives !== undefined ||
    recipesFor(registry, definition.id).some((r) =>
      Object.keys(r.outputs).some((id) => !registry.units.has(id)),
    )
  );
}

/** Whether a building ever makes one of these goods, by itself or from others. */
export const yieldsAny = (
  registry: DefinitionRegistry,
  definition: BuildingDefinition,
  assets: readonly string[],
): boolean =>
  [
    ...Object.keys(definition.production?.baseRatePerHour ?? {}),
    ...Object.keys(definition.production?.seasonal?.yields ?? {}),
    ...recipesFor(registry, definition.id).flatMap((r) => Object.keys(r.outputs)),
  ].some((id) => assets.includes(id));

export interface JobTotals {
  inputs: Needs;
  outputs: AssetAmounts;
  durationMs: number;
}

/** Cost, result and duration of making `quantity` of a recipe as one batch. */
export function jobTotals(
  recipe: RecipeDefinition,
  quantity: number,
  /** How much faster than usual the building works. */
  speedPercent = 0,
): JobTotals {
  const times = (amounts: AssetAmounts): AssetAmounts =>
    Object.fromEntries(Object.entries(amounts).map(([id, n]) => [id, n * quantity]));
  return {
    inputs: times(recipe.inputs),
    outputs: times(recipe.outputs),
    durationMs: Math.ceil(
      (recipe.durationMinutes * MINUTE_MS * quantity * 100) / (100 + speedPercent),
    ),
  };
}
