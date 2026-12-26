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
 * Everything the static definitions turn into an ownable asset: resources are
 * fungible, buildings are unique.
 */
export function listAssetDefinitions(registry: DefinitionRegistry): AssetDefinition[] {
  return [
    ...[...registry.resources.values()].map((r) => ({
      id: r.id,
      name: r.name,
      category: 'resource',
      assetClass: 'fungible' as const,
      isTradeable: true,
      isStackable: true,
    })),
    ...[...registry.buildings.values()].map((b) => ({
      id: b.id,
      name: b.name,
      category: 'building',
      assetClass: 'unique' as const,
      isTradeable: true,
      isStackable: false,
    })),
  ];
}
