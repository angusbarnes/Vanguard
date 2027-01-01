import type { AssetClass } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';

/** Generic asset definition (spec 9.2). */
export interface AssetDefinition {
  id: string;
  name: string;
  category: string;
  assetClass: AssetClass;
  isTradeable: boolean;
  isStackable: boolean;
}

/**
 * Everything the static definitions turn into an ownable asset: resources,
 * items, units and money are fungible, buildings and trophies are unique.
 */
export function listAssetDefinitions(registry: DefinitionRegistry): AssetDefinition[] {
  const fungible = (category: string, definitions: Iterable<{ id: string; name: string }>) =>
    [...definitions].map(({ id, name }) => ({
      id,
      name,
      category,
      assetClass: 'fungible' as const,
      isTradeable: true,
      isStackable: true,
    }));
  const unique = (category: string, definitions: Iterable<{ id: string; name: string }>) =>
    [...definitions].map(({ id, name }) => ({
      id,
      name,
      category,
      assetClass: 'unique' as const,
      isTradeable: true,
      isStackable: false,
    }));
  return [
    ...fungible('resource', registry.resources.values()),
    ...fungible('item', registry.items.values()),
    ...fungible('unit', registry.units.values()),
    ...fungible('currency', [
      { id: registry.config.money.currency, name: registry.config.money.name },
    ]),
    ...unique('building', registry.buildings.values()),
    ...unique('trophy', registry.trophies.values()),
  ];
}

/** Money is in accounts of its own, never in a store (spec 9.8). */
export const isMoney = (registry: DefinitionRegistry, id: string): boolean =>
  id === registry.config.money.currency;

/** Display name of anything ownable, for messages and ledger descriptions. */
export const assetName = (registry: DefinitionRegistry, id: string): string =>
  (
    (isMoney(registry, id) ? registry.config.money : undefined) ??
    registry.resources.get(id) ??
    registry.items.get(id) ??
    registry.units.get(id) ??
    registry.buildings.get(id) ??
    registry.trophies.get(id)
  )?.name ?? id;

/**
 * Splits a building's contents into goods, which a player may collect, and
 * units, which never enter the central inventory (spec 12.2).
 */
export function splitContents(
  registry: DefinitionRegistry,
  contents: Readonly<Record<string, number>>,
): { goods: Record<string, number>; units: Record<string, number> } {
  const goods: Record<string, number> = {};
  const units: Record<string, number> = {};
  for (const [id, quantity] of Object.entries(contents)) {
    (registry.units.has(id) ? units : goods)[id] = quantity;
  }
  return { goods, units };
}
