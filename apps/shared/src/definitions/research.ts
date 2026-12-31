import type { ResearchDefinition } from '../schemas/definitions';

/**
 * Research projects (spec 11.1). `points` is the work universities must do;
 * `cost` is paid once, at the start.
 *
 * Things unlocked by research name it themselves (`requiresResearch` on a
 * recipe), so they are not repeated here.
 */
export const RESEARCH_DEFINITIONS = [
  {
    id: 'improved_mining',
    name: 'Improved Mining',
    description: 'Better tools and shafts for every mine.',
    points: 40,
    cost: { wood: 50, iron: 50 },
    prerequisites: [],
    productionBonus: { resources: ['iron', 'copper', 'gold'], percent: 25 },
  },
  {
    id: 'deep_mining',
    name: 'Deep Mining',
    description: 'Pumps and supports that reach the richest seams.',
    points: 100,
    cost: { iron: 100, copper: 50 },
    prerequisites: ['improved_mining'],
    productionBonus: { resources: ['iron', 'copper', 'gold'], percent: 25 },
  },
  {
    id: 'advanced_manufacturing',
    name: 'Advanced Manufacturing',
    description: 'Assembly lines for heavy machinery.',
    points: 60,
    cost: { copper: 50, gold: 25 },
    prerequisites: [],
    productionBonus: null,
  },
  {
    id: 'petrochemicals',
    name: 'Petrochemical Manufacturing',
    description: 'The first step towards your Saudi-Maxing Dreams',
    points: 80,
    cost: { copper: 80, gold: 100, crude_oil: 300 },
    prerequisites: [],
    productionBonus: null,
  },
  {
    id: 'cavalry_training',
    name: 'Cavalry Training',
    description: 'Teaches your barracks to train mounted troops.',
    points: 40,
    cost: { wood: 50, gold: 20 },
    prerequisites: [],
    productionBonus: null,
  },
  {
    id: 'military_logistics',
    name: 'Military Logistics',
    description: 'Better planning and supply trains for armies on the move.',
    points: 60,
    cost: { wood: 100, iron: 50 },
    prerequisites: [],
    productionBonus: null,
    armySpeedPercent: 20,
  },
  {
    id: 'military_logistics_2',
    name: 'Military Logistics II',
    description: 'Better planning and supply trains for armies on the move.',
    points: 100,
    cost: { wood: 1000, iron: 500, crude_oil: 600 },
    prerequisites: ['military_logistics'],
    productionBonus: null,
    armySpeedPercent: 10,
  },
  {
    id: 'military_logistics_3',
    name: 'Military Logistics III',
    description: 'Better planning and supply trains for armies on the move.',
    points: 200,
    cost: { wood: 10000, iron: 5000, crude_oil: 6000 },
    prerequisites: ['military_logistics_2'],
    productionBonus: null,
    armySpeedPercent: 5,
  },
    {
    id: 'military_logistics_4',
    name: 'Military Logistics IV',
    description: 'Better planning and supply trains for armies on the move.',
    points: 300,
    cost: { wood: 12000, gold: 1000, crude_oil: 6000 },
    prerequisites: ['military_logistics_3'],
    productionBonus: null,
    armySpeedPercent: 2.5,
  },
] as const satisfies readonly ResearchDefinition[];

export type ResearchId = (typeof RESEARCH_DEFINITIONS)[number]['id'];
