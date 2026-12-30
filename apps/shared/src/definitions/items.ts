import type { ItemDefinition } from '../schemas/definitions';

/** Manufactured goods (spec 9.1): fungible assets that are made rather than extracted. */
export const ITEM_DEFINITIONS = [
  {
    id: 'fuel',
    name: 'Fuel',
    description: 'Refined crude oil. Heavy machinery does not move without it.',
  },
] as const satisfies readonly ItemDefinition[];

export type ItemId = (typeof ITEM_DEFINITIONS)[number]['id'];
