import type { AbundanceGradeDefinition, ResourceDefinition } from '../schemas/definitions';

/**
 * Geographic resource types (spec 6.3). In milestone 3 each of these becomes
 * a fungible asset definition; the ids here are the stable keys.
 *
 * How much the prices of commodities move follows the real world, at about twice
 * the speed: oil a lot, food a little but with the seasons (spec 10.6).
 */
export const RESOURCE_DEFINITIONS = [
  {
    id: 'iron',
    name: 'Iron',
    description: 'Common ore used for tools, weapons and heavy industry.',
    category: 'mineral',
    market: {
      basePrice: 10,
      depth: 500_000,
      spread: 0.02,
      volatility: 0.035,
      reversionDays: 10,
    },
  },
  {
    id: 'copper',
    name: 'Copper',
    description: 'Conductive ore used in manufacturing.',
    category: 'mineral',
    market: {
      basePrice: 12,
      depth: 500_000,
      spread: 0.015,
      volatility: 0.025,
      reversionDays: 10,
    },
  },
  {
    id: 'gold',
    name: 'Gold',
    description: 'Rare precious metal; the basis of currency and trade.',
    category: 'mineral',
    market: {
      basePrice: 100,
      depth: 50000,
      spread: 0.01,
      volatility: 0.015,
      reversionDays: 20,
    },
  },
  {
    id: 'wood',
    name: 'Wood',
    description: 'Timber harvested from forests, used in construction.',
    category: 'organic',
    market: {
      basePrice: 6,
      depth: 5_000_000,
      spread: 0.02,
      volatility: 0.035,
      reversionDays: 10,
    },
  },
  {
    id: 'crude_oil',
    name: 'Crude Oil',
    description: "Liquid gold. Texan Syrrup. The Ol' Dinosaur Gravy.",
    category: 'organic',
    market: {
      basePrice: 15,
      depth: 800_000,
      spread: 0.02,
      volatility: 0.05,
      reversionDays: 10,
    },
  },
  {
    // Farms grew this before they had crops. Nothing makes it any more; it is eaten first.
    id: 'food',
    name: 'Rations',
    description: 'Stocks from before farms grew crops. The people in your houses eat them first.',
    category: 'organic',
    tags: ['food'],
  },
  {
    id: 'potatoes',
    name: 'Potatoes',
    description: 'Grown on farms. People eat them as they are.',
    category: 'organic',
    tags: ['food'],
    market: {
      basePrice: 4,
      depth: 240_000,
      spread: 0.015,
      volatility: 0.008,
      reversionDays: 5,
      season: { peakMonth: 6, amplitude: 0.05 },
    },
  },
  {
    id: 'fish',
    name: 'Fish',
    description: 'Caught by fisheries. People eat it.',
    category: 'organic',
    tags: ['food'],
    market: {
      basePrice: 5,
      depth: 240_000,
      spread: 0.015,
      volatility: 0.012,
      reversionDays: 5,
      season: { peakMonth: 2, amplitude: 0.05 },
    },
  },
  {
    id: 'wheat',
    name: 'Wheat',
    description: 'Grown on farms to feed chickens and cows.',
    category: 'organic',
    tags: ['animal_feed'],
    market: {
      basePrice: 3,
      depth: 240_000,
      spread: 0.015,
      volatility: 0.02,
      reversionDays: 7,
      season: { peakMonth: 5, amplitude: 0.06 },
    },
  },
  {
    id: 'corn',
    name: 'Corn',
    description: 'Grown on farms to feed chickens and cows.',
    category: 'organic',
    tags: ['animal_feed'],
    market: {
      basePrice: 3,
      depth: 240_000,
      spread: 0.015,
      volatility: 0.02,
      reversionDays: 7,
      season: { peakMonth: 6, amplitude: 0.06 },
    },
  },
  {
    id: 'sunflowers',
    name: 'Sunflowers',
    description: 'Every farm has a harvest of them once every three months.',
    category: 'organic',
    market: {
      basePrice: 30,
      depth: 30000,
      spread: 0.02,
      volatility: 0.025,
      reversionDays: 7,
      season: { peakMonth: 8, amplitude: 0.08 },
    },
  },
  {
    id: 'honey',
    name: 'Honey',
    description: 'Made by the bees of an apiary. People eat it, though it seems a waste.',
    category: 'organic',
    tags: ['food'],
    market: {
      basePrice: 14,
      depth: 90000,
      spread: 0.015,
      volatility: 0.01,
      reversionDays: 7,
      season: { peakMonth: 3, amplitude: 0.05 },
    },
  },
] as const satisfies readonly ResourceDefinition[];

/**
 * Static deposit quality grades (spec 6.3: "The MVP should use static
 * abundance grades"). Multipliers are initial balance values and are expected
 * to be tuned.
 */
export const ABUNDANCE_GRADE_DEFINITIONS = [
  { id: 'poor', name: 'Poor', rank: 0, productionMultiplier: 0.5 },
  { id: 'moderate', name: 'Moderate', rank: 1, productionMultiplier: 1.0 },
  { id: 'rich', name: 'Rich', rank: 2, productionMultiplier: 1.5 },
  { id: 'exceptional', name: 'Exceptional', rank: 3, productionMultiplier: 2.0 },
  { id: 'oregasmic', name: 'Ore-gasmic', rank: 4, productionMultiplier: 2.5 },
] as const satisfies readonly AbundanceGradeDefinition[];

export type ResourceId = (typeof RESOURCE_DEFINITIONS)[number]['id'];
export type AbundanceGradeId = (typeof ABUNDANCE_GRADE_DEFINITIONS)[number]['id'];
