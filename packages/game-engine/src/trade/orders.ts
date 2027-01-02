import type { DefinitionRegistry } from '../definitions/registry';
import { isMoney } from '../assets/definitions';

/** What a trading post can be told to buy or sell (spec 10.7): goods, not money or units. */
export const isOrderable = (registry: DefinitionRegistry, assetId: string): boolean =>
  (registry.resources.has(assetId) || registry.items.has(assetId)) && !isMoney(registry, assetId);
