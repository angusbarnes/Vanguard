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
      'Anchors a region: collects from your nearby buildings every game hour while you are online and for 12 hours after, keeps rivals from building close by, strengthens your armies there, and supplies a little wood and iron. Can house guards.',
    placement: { terrain: ['grassland', 'forest', 'hills', 'desert'], deposit: null },
    construction: {
      cost: { wood: 300, iron: 150, copper: 50, gold: 25 },
      durationMinutes: 360,
      freeFirst: true,
      freeAfterLoss: true,
    },
    production: null,
    effects: { collectionRadius: 6, protectionRadius: 6, defenceBonusPercent: 20 },
    incomePerDay: { wood: 10, iron: 10 },
    garrison: { defensiveRadius: null },
    health: 1000,
    // Otherwise one hit would open its land to rivals and stop the income that pays for repairs.
    worksWhileDamaged: true,
  },
  {
    id: 'mine',
    name: 'Mine',
    description: 'Extracts one mineral from the deposit it is built on.',
    placement: {
      terrain: ['hills', 'mountains', 'desert', 'grassland'],
      deposit: { resources: ['iron', 'copper', 'gold'], range: 0 },
    },
    construction: { cost: { wood: 60, iron: 20 }, durationMinutes: 120, freeFirst: true },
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
    construction: { cost: { wood: 40, iron: 10 }, durationMinutes: 60, freeFirst: true },
    production: { baseRatePerHour: { wood: 12 }, storageHours: 12 },
    effects: null,
    health: 100,
  },
  {
    id: 'farm',
    name: 'Farm',
    description: 'Grows food for your people.',
    placement: { terrain: ['grassland', 'hills'], deposit: null },
    construction: { cost: { wood: 40, iron: 10 }, durationMinutes: 60, freeFirst: true },
    production: { baseRatePerHour: { food: 20 }, storageHours: 12 },
    effects: null,
    health: 100,
  },
  {
    id: 'house',
    name: 'Houses',
    description:
      'Homes for 50 people. They arrive and stay while there is food, which they eat every hour.',
    placement: { terrain: ['grassland', 'forest', 'hills', 'desert'], deposit: null },
    construction: {
      cost: { wood: 60, iron: 10 },
      durationMinutes: 30,
      freeFirst: false,
      requiresBuilding: 'farm',
    },
    production: null,
    effects: null,
    housing: { capacity: 50 },
    health: 100,
  },
  {
    id: 'builders_hut',
    name: "Builders' Hut",
    description: 'One more builder. Each hut needs 100 housed people of its own.',
    placement: { terrain: ['grassland', 'forest', 'hills', 'desert'], deposit: null },
    construction: { cost: { wood: 80, iron: 20 }, durationMinutes: 30, freeFirst: false },
    production: null,
    effects: null,
    housesBuilders: 1,
    peopleRequired: 100,
    health: 100,
  },
  {
    id: 'university',
    name: 'University',
    description:
      'Generates research points towards your current research project. Can house guards.',
    placement: { terrain: ['grassland', 'forest', 'hills', 'desert'], deposit: null },
    construction: {
      cost: { wood: 150, iron: 80, copper: 40, gold: 20 },
      durationMinutes: 240,
      freeFirst: false,
    },
    production: null,
    effects: null,
    research: { pointsPerHour: 10 },
    garrison: { defensiveRadius: null },
    health: 200,
  },
  {
    id: 'factory',
    name: 'Factory',
    description: 'Turns resources into goods and military equipment.',
    placement: { terrain: ['grassland', 'forest', 'hills', 'desert'], deposit: null },
    construction: {
      cost: { wood: 150, iron: 100, copper: 40 },
      durationMinutes: 240,
      freeFirst: false,
    },
    production: null,
    effects: null,
    health: 200,
  },
  {
    id: 'refinery',
    name: 'Oil Refinery',
    description:
      'Turns petrochemicals into other petrochemicals. Works continuously: choose what to make, and it goes on while you have the inputs.',
    placement: { terrain: ['grassland', 'forest', 'hills', 'desert', 'water'], deposit: null },
    construction: {
      cost: { wood: 80, iron: 150, copper: 100 },
      durationMinutes: 240,
      freeFirst: false,
    },
    production: null,
    recipeMode: 'continuous',
    effects: null,
    health: 200,
  },
  {
    id: 'barracks',
    name: 'Barracks',
    description: 'Recruits soldiers and houses your units.',
    placement: { terrain: ['grassland', 'forest', 'hills', 'desert'], deposit: null },
    construction: { cost: { wood: 120, iron: 40 }, durationMinutes: 120, freeFirst: false },
    production: null,
    effects: null,
    garrison: { defensiveRadius: 2 },
    health: 200,
  },
  {
    id: 'outpost',
    name: 'Outpost',
    description: 'A cheap forward base that houses units but cannot recruit them.',
    placement: { terrain: ['grassland', 'forest', 'hills', 'desert'], deposit: null },
    construction: { cost: { wood: 80, iron: 20 }, durationMinutes: 60, freeFirst: false },
    production: null,
    effects: null,
    garrison: { defensiveRadius: 2 },
    health: 150,
  },
] as const satisfies readonly BuildingDefinition[];

export type BuildingTypeId = (typeof BUILDING_DEFINITIONS)[number]['id'];
