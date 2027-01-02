import { splitContents } from '../assets/definitions';
import { HOUR_MS } from '../clock/game-clock';
import type { DefinitionRegistry } from '../definitions/registry';

type Amounts = Readonly<Record<string, number>>;

/**
 * Whether goods still go to the stores of a player by themselves (spec 8.3): always
 * while they are online, and for some hours after they have left.
 */
export const isCollectedFor = (
  registry: DefinitionRegistry,
  /** Real time, ms (spec 5.6); null for a player who is online. */
  absentSince: number | null,
  /** Real time, ms. */
  realNow: number,
): boolean =>
  absentSince === null || realNow <= absentSince + registry.config.offlineCollectionHours * HOUR_MS;

/** What a building holds that can be collected: units stay where they are (spec 12.2). */
export function collectableGoods(
  registry: DefinitionRegistry,
  /** What is in it, units included. */
  contents: Amounts,
  /** What it has made since that was written down. */
  made: Amounts,
): Record<string, number> {
  const { goods } = splitContents(registry, contents);
  for (const [id, n] of Object.entries(made)) goods[id] = (goods[id] ?? 0) + n;
  return goods;
}

export type CollectionRefusal =
  | { code: 'UNITS_NOT_COLLECTABLE' }
  | { code: 'INSUFFICIENT_ASSETS'; assetId: string; held: number };

/** Why a player cannot collect these amounts; null if they can. */
export function collectionRefusal(
  registry: DefinitionRegistry,
  wanted: Amounts,
  available: Amounts,
): CollectionRefusal | null {
  for (const [assetId, quantity] of Object.entries(wanted)) {
    if (registry.units.has(assetId)) return { code: 'UNITS_NOT_COLLECTABLE' };
    const held = available[assetId] ?? 0;
    if (quantity > held) return { code: 'INSUFFICIENT_ASSETS', assetId, held };
  }
  return null;
}
