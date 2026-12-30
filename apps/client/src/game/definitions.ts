import { assetName as fungibleName, loadDefaultDefinitions } from '@vanguard/game-engine';
import type { TerrainDefinition } from '@vanguard/shared';

/**
 * The same definitions the server uses, for display and for previewing rules
 * (is this placement valid, how much has been produced). The server's answer
 * is always the one that counts.
 */
export const definitions = loadDefaultDefinitions();

/** Display lookups. Fall back to the raw id for data this client does not know. */
export const terrainDefinition = (id: string) => definitions.terrain.get(id);
export const terrainName = (id: string) => definitions.terrain.get(id)?.name ?? id;
export const resourceName = (id: string) => definitions.resources.get(id)?.name ?? id;
export const gradeDefinition = (id: string) => definitions.abundanceGrades.get(id);
export const gradeName = (id: string) => definitions.abundanceGrades.get(id)?.name ?? id;
export const buildingDefinition = (id: string) => definitions.buildings.get(id);
export const buildingName = (id: string) => definitions.buildings.get(id)?.name ?? id;
export const researchName = (id: string) => definitions.research.get(id)?.name ?? id;
/** Name of any asset: resource, item, unit or building. */
export const assetName = (id: string) =>
  definitions.buildings.get(id)?.name ?? fungibleName(definitions, id);

export const RESOURCE_IDS = [...definitions.resources.keys()];
export const ITEM_IDS = [...definitions.items.keys()];

export const CONSTRUCTION_POLICY_LABEL: Record<TerrainDefinition['constructionPolicy'], string> = {
  general: 'Most buildings can be built here',
  restricted: 'Only specialised buildings (e.g. mines) can be built here',
  none: 'Nothing can be built here',
};
