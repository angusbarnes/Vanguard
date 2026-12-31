import {
  ABUNDANCE_GRADE_DEFINITIONS,
  ARMY_NAMES,
  ARMY_TIER_DEFINITIONS,
  BATTLE_NAMES,
  BUILDING_DEFINITIONS,
  GAME_CONFIG,
  ITEM_DEFINITIONS,
  RECIPE_DEFINITIONS,
  RESEARCH_DEFINITIONS,
  RESOURCE_DEFINITIONS,
  TAG_DEFINITIONS,
  TERRAIN_DEFINITIONS,
  TROPHY_DEFINITIONS,
  UNIT_DEFINITIONS,
} from '@vanguard/shared';
import { createDefinitionRegistry, type DefinitionRegistry } from './registry';

/** Builds the registry from the definitions shipped in @vanguard/shared. */
export function loadDefaultDefinitions(): DefinitionRegistry {
  return createDefinitionRegistry({
    terrain: TERRAIN_DEFINITIONS,
    resources: RESOURCE_DEFINITIONS,
    abundanceGrades: ABUNDANCE_GRADE_DEFINITIONS,
    items: ITEM_DEFINITIONS,
    tags: TAG_DEFINITIONS,
    units: UNIT_DEFINITIONS,
    buildings: BUILDING_DEFINITIONS,
    recipes: RECIPE_DEFINITIONS,
    research: RESEARCH_DEFINITIONS,
    trophies: TROPHY_DEFINITIONS,
    battleNames: BATTLE_NAMES,
    armyTiers: ARMY_TIER_DEFINITIONS,
    armyNames: ARMY_NAMES,
    config: GAME_CONFIG,
  });
}
