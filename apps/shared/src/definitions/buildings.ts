import type { BuildingDefinition } from '../schemas/definitions';

/**
 * Building types (spec 7.2). All numbers are provisional balance values.
 * A building's id is also the id of its (unique) asset definition.
 */
export const BUILDING_DEFINITIONS = [
  {
    id: 'capital',
    name: 'Capital',
    description:
      'Anchors a region: collects from your nearby buildings every game hour and keeps rivals from building close by.',
    placement: { terrain: ['grassland', 'forest', 'hills', 'desert'], deposit: null },
    construction: {
      cost: { wood: 300, iron: 150, copper: 50, gold: 25 },
      durationMinutes: 360,
      freeFirst: true,
    },
    production: null,
    effects: { collectionRadius: 6, protectionRadius: 6 },
    health: 1000,
  },
  {
    id: 'mine',
    name: 'Mine',
    description: 'Extracts one mineral from the deposit it is built on.',
    placement: {
      terrain: ['hills', 'mountains', 'desert', 'grassland'],
      deposit: { resources: ['iron', 'copper', 'gold'], range: 0 },
    },
    construction: { cost: { wood: 60, iron: 20 }, durationMinutes: 120, freeFirst: false },
    production: { baseRatePerHour: { iron: 10, copper: 8, gold: 3 }, storageHours: 12 },
    effects: null,
    health: 100,
  },
  {
    id: 'rig',
    name: 'Oil Rig',
    description: 'Extracts one mineral from the deposit it is built on.',
    placement: {
      terrain: ['water'],
      deposit: { resources: ['crude_oil'], range: 0 },
    },
    construction: { cost: { iron: 100 }, durationMinutes: 220, freeFirst: false },
    production: { baseRatePerHour: { crude_oil: 50 }, storageHours: 12 },
    effects: null,
    health: 100,
  },
  {
    id: 'lumbermill',
    name: 'Lumbermill',
    description: 'Harvests wood from a deposit on its own tile or a neighbouring one.',
    placement: {
      terrain: ['forest', 'grassland', 'hills', 'desert'],
      deposit: { resources: ['wood'], range: 1 },
    },
    construction: { cost: { wood: 40, iron: 10 }, durationMinutes: 60, freeFirst: false },
    production: { baseRatePerHour: { wood: 12 }, storageHours: 12 },
    effects: null,
    health: 100,
  },
] as const satisfies readonly BuildingDefinition[];

export type BuildingTypeId = (typeof BUILDING_DEFINITIONS)[number]['id'];
