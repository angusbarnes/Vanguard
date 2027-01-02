import type { TerrainDefinition } from '../schemas/definitions';

/**
 * Initial terrain types (spec 6.2). Terrain is data, not code: rules consult
 * these properties rather than checking terrain ids directly.
 *
 * Terrain does not change how fast anything moves. What it `blocks` has to go
 * round (spec 12.8): convoys (`wheeled`) and armies (`foot`).
 */
export const TERRAIN_DEFINITIONS = [
  {
    id: 'grassland',
    name: 'Grassland',
    description: 'Open land suitable for general construction.',
    constructionPolicy: 'general',
    naturalResources: [],
    landCost: 1,
  },
  {
    id: 'forest',
    name: 'Forest',
    description: 'Woodland; the source of timber for lumbermills.',
    constructionPolicy: 'general',
    naturalResources: ['wood'],
    landCost: 1.3,
    battle: { softCoverPercent: 25, armouredCoverPercent: 0, armouredPenaltyPercent: 25 },
  },
  {
    id: 'hills',
    name: 'Hills',
    description: 'Rolling hills containing mineral deposits.',
    constructionPolicy: 'general',
    naturalResources: ['iron', 'copper', 'gold'],
    landCost: 1.5,
    battle: { softCoverPercent: 20, armouredCoverPercent: 20, armouredPenaltyPercent: 0 },
  },
  {
    id: 'mountains',
    name: 'Mountains',
    description: 'Rich in minerals, but only specialised buildings can be constructed.',
    constructionPolicy: 'restricted',
    naturalResources: ['iron', 'copper', 'gold'],
    landCost: 2.2,
    blocks: ['wheeled', 'foot'],
    battle: { softCoverPercent: 35, armouredCoverPercent: 35, armouredPenaltyPercent: 40 },
  },
  {
    id: 'water',
    name: 'Water',
    description: 'Lakes and seas. Oil rigs may be constructed here.',
    constructionPolicy: 'restricted',
    naturalResources: ['crude_oil'],
    landCost: 2.2,
    blocks: ['wheeled', 'foot'],
  },
  {
    id: 'desert',
    name: 'Desert',
    description: 'Arid land suitable for construction but with limited resources.',
    constructionPolicy: 'general',
    naturalResources: ['gold'],
    landCost: 1.15,
  },
] as const satisfies readonly TerrainDefinition[];

export type TerrainId = (typeof TERRAIN_DEFINITIONS)[number]['id'];
