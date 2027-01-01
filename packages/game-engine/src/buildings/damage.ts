import type { AssetAmounts, BuildingDefinition } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';
import { subtractUnits, type UnitCounts } from '../military/combat';

/** Damage to buildings, and what follows from it (spec 16). Times are game time in ms. */

/**
 * Until when a building has done its work: up to now, or up to the moment it
 * was damaged. Production, jobs and research all stop at the same moment, and
 * none of them has to be written down when it comes.
 */
export const workedUntil = (
  definition: BuildingDefinition | undefined,
  damagedAt: number | null,
  now: number,
): number => (damagedAt === null || definition?.worksWhileDamaged ? now : Math.min(now, damagedAt));

/**
 * Damage of one strike. Rounding down makes a handful of soldiers harmless.
 * Against a fortified building only real siege weapons do full damage.
 */
export function strikeDamage(
  registry: DefinitionRegistry,
  units: UnitCounts,
  fortified = false,
): number {
  const { damageRate, fortifiedSiegePower, fortifiedDamage } = registry.config.siege;
  let power = 0;
  for (const [id, n] of Object.entries(units)) {
    const each = registry.units.get(id)?.siegePower ?? 0;
    power += n * each * (fortified && each < fortifiedSiegePower ? fortifiedDamage : 1);
  }
  return Math.floor(power * damageRate);
}

/** What it costs to make a building whole again: in proportion to the damage. */
export function repairCost(
  registry: DefinitionRegistry,
  definition: BuildingDefinition,
  health: number,
): AssetAmounts {
  const missing = Math.max(0, definition.health - health);
  const scale = missing * registry.config.repairCostPercent;
  return Object.fromEntries(
    Object.entries(definition.construction.cost)
      // Multiplied first and divided last, so that whole results stay whole.
      .map(([id, n]): [string, number] => [id, Math.ceil((n * scale) / (definition.health * 100))])
      .filter(([, n]) => n > 0),
  );
}

export interface Spoils {
  /** For the inventory of whoever destroyed the building. */
  goods: Record<string, number>;
  /** Equipment, for the army that did it. */
  units: Record<string, number>;
}

/** The part of a destroyed building's contents that its destroyer takes. The rest is lost. */
export function spoilsOf(registry: DefinitionRegistry, contents: UnitCounts): Spoils {
  const spoils: Spoils = { goods: {}, units: {} };
  for (const [id, n] of Object.entries(contents)) {
    const unit = registry.units.get(id);
    if (unit && !unit.capturable) continue;
    const taken = Math.floor((n * registry.config.siege.lootPercent) / 100);
    if (taken > 0) spoils[unit ? 'units' : 'goods'][id] = taken;
  }
  return spoils;
}

/**
 * From when production counts once a building is whole again. It stood still
 * meanwhile, but time spent on an unfinished unit before that still counts.
 */
export const productionAfterRepair = (
  /** Up to when its production has been written down. */
  lastProductionAt: number,
  stoppedAt: number,
  now: number,
): number =>
  Math.max(
    lastProductionAt, // Damaged before it was finished.
    now - Math.max(0, stoppedAt - lastProductionAt),
  );

/** What becomes of the contents of a destroyed building. */
export interface Fall {
  /** Goods for the player who destroyed it. */
  loot: Record<string, number>;
  /** Everything else, apart from the units that were captured. */
  lost: Record<string, number>;
}

/** Divides the contents of a destroyed building (spec 16.7). Only who is there can take something. */
export function divideContents(
  registry: DefinitionRegistry,
  contents: UnitCounts,
  { captured, canLoot }: { captured: UnitCounts; canLoot: boolean },
): Fall {
  const loot = canLoot ? spoilsOf(registry, contents).goods : {};
  return { loot, lost: subtractUnits(subtractUnits(contents, loot), captured) };
}
