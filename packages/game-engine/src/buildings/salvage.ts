import type { AssetAmounts, BuildingDefinition, GameConfig } from '@vanguard/shared';
import { isMoney } from '../assets/definitions';
import type { DefinitionRegistry } from '../definitions/registry';
import { constructionCost } from './costs';

/** What a building that its owner takes down again gives back (spec 7.8). */

export interface Salvage {
  /** The part of what was paid for it that comes back. */
  refund: AssetAmounts;
  /** What is found in the rubble besides, each between these amounts. */
  yields: GameConfig['salvage']['yields'];
}

/** What was paid for a building. One from before this was written down cost the list price. */
export const paidFor = (definition: BuildingDefinition, paid: AssetAmounts | null): AssetAmounts =>
  paid ?? constructionCost(definition, 0);

export function salvageOf(
  registry: DefinitionRegistry,
  definition: BuildingDefinition,
  paid: AssetAmounts | null,
): Salvage {
  const { refundPercent, yields } = {
    ...registry.config.salvage,
    ...definition.construction.salvage,
  };
  const refund = Object.entries(paidFor(definition, paid))
    .filter(([id]) => !isMoney(registry, id))
    .map(([id, n]) => [id, Math.floor((n * refundPercent) / 100)] as const)
    .filter(([, n]) => n > 0);
  return { refund: Object.fromEntries(refund), yields };
}
