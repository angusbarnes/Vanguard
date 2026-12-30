import type { RecipeDefinition } from '../schemas/definitions';

/**
 * What buildings can make from what (spec 11.2). Recruiting soldiers is a
 * recipe too: a barracks turns resources into units exactly as a factory
 * turns them into goods. Amounts and times are for a quantity of one.
 */
export const RECIPE_DEFINITIONS = [
  {
    id: 'fuel',
    name: 'Fuel',
    madeAt: ['factory'],
    inputs: { crude_oil: 20 },
    outputs: { fuel: 10 },
    durationMinutes: 30,
    requiresResearch: null,
  },
  {
    id: 'fuel_efficient',
    name: 'Fuel',
    madeAt: ['refinery'],
    inputs: { crude_oil: 20 },
    outputs: { fuel: 15 },
    durationMinutes: 20,
    requiresResearch: 'petrochemicals',
  },
  {
    id: 'tank',
    name: 'Tank',
    madeAt: ['factory'],
    inputs: { iron: 100, copper: 40, gold: 20, fuel: 10 },
    outputs: { tank: 1 },
    durationMinutes: 240,
    requiresResearch: 'advanced_manufacturing',
  },
  {
    id: 'infantry',
    name: 'Infantry',
    madeAt: ['barracks'],
    inputs: { iron: 15, wood: 10 },
    outputs: { infantry: 1 },
    durationMinutes: 10,
    requiresResearch: null,
  },
  {
    id: 'cavalry',
    name: 'Cavalry',
    madeAt: ['barracks'],
    inputs: { iron: 25, wood: 20, gold: 5 },
    outputs: { cavalry: 1 },
    durationMinutes: 20,
    requiresResearch: 'cavalry_training',
  },
] as const satisfies readonly RecipeDefinition[];

export type RecipeId = (typeof RECIPE_DEFINITIONS)[number]['id'];
