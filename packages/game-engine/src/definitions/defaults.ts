import {
  ABUNDANCE_GRADE_DEFINITIONS,
  BUILDING_DEFINITIONS,
  GAME_CONFIG,
  ITEM_DEFINITIONS,
  RECIPE_DEFINITIONS,
  RESEARCH_DEFINITIONS,
  RESOURCE_DEFINITIONS,
  TERRAIN_DEFINITIONS,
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
    units: UNIT_DEFINITIONS,
    buildings: BUILDING_DEFINITIONS,
    recipes: RECIPE_DEFINITIONS,
    research: RESEARCH_DEFINITIONS,
    config: GAME_CONFIG,
  });
}
