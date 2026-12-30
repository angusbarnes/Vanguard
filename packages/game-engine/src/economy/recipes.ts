import type { AssetAmounts, BuildingDefinition, RecipeDefinition } from '@vanguard/shared';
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
    recipesFor(registry, definition.id).some((r) =>
      Object.keys(r.outputs).some((id) => !registry.units.has(id)),
    )
  );
}

export interface JobTotals {
  inputs: AssetAmounts;
  outputs: AssetAmounts;
  durationMs: number;
}

/** Cost, result and duration of making `quantity` of a recipe as one batch. */
export function jobTotals(recipe: RecipeDefinition, quantity: number): JobTotals {
  const times = (amounts: AssetAmounts): AssetAmounts =>
    Object.fromEntries(Object.entries(amounts).map(([id, n]) => [id, n * quantity]));
  return {
    inputs: times(recipe.inputs),
    outputs: times(recipe.outputs),
    durationMs: recipe.durationMinutes * MINUTE_MS * quantity,
  };
}
