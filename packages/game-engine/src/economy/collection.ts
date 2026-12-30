import { HOUR_MS } from '../clock/game-clock';
import type { DefinitionRegistry } from '../definitions/registry';

/**
 * Whether capitals still collect for a player (spec 8.3): always while they are
 * online, and for some hours after they have left.
 */
export const isCollectedFor = (
  registry: DefinitionRegistry,
  /** Game time, ms; null for a player who is online. */
  absentSince: number | null,
  now: number,
): boolean =>
  absentSince === null || now <= absentSince + registry.config.offlineCollectionHours * HOUR_MS;
