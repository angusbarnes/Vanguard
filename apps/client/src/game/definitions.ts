import {
  ABUNDANCE_GRADE_DEFINITIONS,
  RESOURCE_DEFINITIONS,
  TERRAIN_DEFINITIONS,
  type AbundanceGradeDefinition,
  type ResourceDefinition,
  type TerrainDefinition,
} from '@vanguard/shared';

/** Display lookups for definition ids. Falls back to the raw id for unknown data. */
const terrainById = new Map<string, TerrainDefinition>(TERRAIN_DEFINITIONS.map((d) => [d.id, d]));
const resourceById = new Map<string, ResourceDefinition>(
  RESOURCE_DEFINITIONS.map((d) => [d.id, d]),
);
const gradeById = new Map<string, AbundanceGradeDefinition>(
  ABUNDANCE_GRADE_DEFINITIONS.map((d) => [d.id, d]),
);

export const terrainDefinition = (id: string) => terrainById.get(id);
export const terrainName = (id: string) => terrainById.get(id)?.name ?? id;
export const resourceName = (id: string) => resourceById.get(id)?.name ?? id;
export const gradeDefinition = (id: string) => gradeById.get(id);
export const gradeName = (id: string) => gradeById.get(id)?.name ?? id;

export const CONSTRUCTION_POLICY_LABEL: Record<TerrainDefinition['constructionPolicy'], string> = {
  general: 'Most buildings can be built here',
  restricted: 'Only specialised buildings (e.g. mines) can be built here',
  none: 'Nothing can be built here',
};
