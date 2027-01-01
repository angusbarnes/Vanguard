import type { SupplyResource } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';
import type { CompletedResearch } from '../research/research';
import type { SupplyLevels, UnitCounts } from './combat';

/**
 * What armies use up (spec 14.9): ammunition for rifles and guns on vehicles,
 * fuel for vehicles, shells for artillery. The three are items like any other,
 * made in factories.
 */

export const SUPPLY_RESOURCES: readonly SupplyResource[] = ['ammunition', 'fuel', 'shells'];

export type Supplies = Record<SupplyResource, number>;

export const noSupplies = (): Supplies => ({ ammunition: 0, fuel: 0, shells: 0 });

/** What one round of battle, or one volley, takes from an army of these units. */
export function supplyNeed(registry: DefinitionRegistry, units: UnitCounts): Supplies {
  const need = noSupplies();
  for (const [id, n] of Object.entries(units)) {
    const supply = registry.units.get(id)?.supply;
    for (const resource of supply?.uses ?? []) need[resource] += n / supply!.per;
  }
  for (const resource of SUPPLY_RESOURCES) need[resource] = Math.ceil(need[resource] - 1e-9);
  return need;
}

/** The most an army of these units carries. */
export function supplyCapacity(
  registry: DefinitionRegistry,
  units: UnitCounts,
  /** From research, on top of the usual. */
  extraPercent = 0,
): Supplies {
  const capacity = supplyNeed(registry, units);
  const rounds = registry.config.supply.rounds * (1 + extraPercent / 100);
  for (const resource of SUPPLY_RESOURCES) {
    capacity[resource] = Math.ceil(capacity[resource] * rounds);
  }
  return capacity;
}

/** Takes what is needed from `supplies`, as far as it goes, and says how much of it there was. */
export function useSupplies(supplies: Supplies, need: Supplies): SupplyLevels {
  const levels: SupplyLevels = { ammunition: 1, fuel: 1, shells: 1 };
  for (const resource of SUPPLY_RESOURCES) {
    if (need[resource] === 0) continue;
    const used = Math.min(need[resource], supplies[resource]);
    supplies[resource] -= used;
    levels[resource] = used / need[resource];
  }
  return levels;
}

export interface ResearchEffects {
  /** Added to the defence bonus of capitals, in percent. */
  defenceBonusPercent: number;
  /** Tiles added to the range of artillery. */
  rangeBonus: number;
  /** Added to what armies carry, in percent. */
  supplyCapacityPercent: number;
  /** Game minutes after which a standing army is dug in. */
  digInMinutes: number;
  /** How much faster convoys go. */
  convoySpeedPercent: number;
  /** How many more convoys the player can have. */
  convoyLimit: number;
  /** Added to the share of soldiers that hospitals save. */
  recoveryPercent: number;
}

/** What research completed by `time` changes about fighting. */
export function researchEffects(
  registry: DefinitionRegistry,
  completed: readonly CompletedResearch[],
  time: number,
): ResearchEffects {
  const effects: ResearchEffects = {
    defenceBonusPercent: 0,
    rangeBonus: 0,
    supplyCapacityPercent: 0,
    digInMinutes: registry.config.battle.dugIn.minutes,
    convoySpeedPercent: 0,
    convoyLimit: 0,
    recoveryPercent: 0,
  };
  for (const { researchId, completedAt } of completed) {
    const research = registry.research.get(researchId);
    if (!research || completedAt > time) continue;
    effects.defenceBonusPercent += research.defenceBonusPercent ?? 0;
    effects.rangeBonus += research.rangeBonus ?? 0;
    effects.supplyCapacityPercent += research.supplyCapacityPercent ?? 0;
    effects.convoySpeedPercent += research.convoySpeedPercent ?? 0;
    effects.convoyLimit += research.convoyLimit ?? 0;
    effects.recoveryPercent += research.recoveryPercent ?? 0;
    effects.digInMinutes = Math.min(effects.digInMinutes, research.digInMinutes ?? Infinity);
  }
  return effects;
}
