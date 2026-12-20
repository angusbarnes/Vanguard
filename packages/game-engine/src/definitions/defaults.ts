import {
  ABUNDANCE_GRADE_DEFINITIONS,
  RESOURCE_DEFINITIONS,
  TERRAIN_DEFINITIONS,
} from '@vanguard/shared';
import { createDefinitionRegistry, type DefinitionRegistry } from './registry';

/** Builds the registry from the definitions shipped in @vanguard/shared. */
export function loadDefaultDefinitions(): DefinitionRegistry {
  return createDefinitionRegistry({
    terrain: TERRAIN_DEFINITIONS,
    resources: RESOURCE_DEFINITIONS,
    abundanceGrades: ABUNDANCE_GRADE_DEFINITIONS,
  });
}
