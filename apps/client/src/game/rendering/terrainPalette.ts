import type { TerrainId } from '@vanguard/shared';

/**
 * Placeholder terrain colours until art conventions (tile size, sprites,
 * manifest) are decided. Presentation only: kept in the client, not in the
 * shared game definitions.
 */
export const TERRAIN_COLOURS: Record<TerrainId, number> = {
  grassland: 0x7fae5b,
  forest: 0x3f6f3a,
  hills: 0xa8945f,
  mountains: 0x8a8580,
  water: 0x3f78a8,
  desert: 0xd9c58c,
};
