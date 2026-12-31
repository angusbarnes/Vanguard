import type { ItemDefinition } from '../schemas/definitions';

/** Manufactured goods (spec 9.1): fungible assets that are made rather than extracted. */
export const ITEM_DEFINITIONS = [
  {
    id: 'coins',
    name: 'Coins',
    description: 'Money. The market pays it for commodities, and takes it for them.',
  },
  {
    id: 'fuel',
    name: 'Fuel',
    description: 'Refined crude oil. Heavy machinery does not move without it.',
  },
  {
    id: 'firearms',
    name: 'Firearms',
    description: 'Built into machine gun and anti-tank teams when they are recruited.',
  },
  {
    id: 'engines',
    name: 'Engines',
    description: 'Built into vehicles.',
  },
  {
    id: 'explosives',
    name: 'Explosives',
    description: 'Used for shells and for training engineers.',
  },
  {
    id: 'ammunition',
    name: 'Ammunition',
    description: 'Armies use it up in every round of battle.',
  },
  {
    id: 'shells',
    name: 'Shells',
    description: 'Artillery and bunkers use one for every volley of five guns.',
  },
  {
    id: 'eggs',
    name: 'Eggs',
    description: 'Laid on chicken farms. People eat them, and chicks hatch from them.',
    tags: ['food'],
  },
  {
    id: 'chicks',
    name: 'Baby Chickens',
    description: 'Hatched on a chicken farm, to be raised on one.',
  },
  {
    id: 'poultry',
    name: 'Chicken',
    description: 'What becomes of baby chickens. People eat it.',
    tags: ['food'],
  },
  {
    id: 'steak',
    name: 'Steak',
    description: 'From cow farms. People eat it.',
    tags: ['food'],
  },
] as const satisfies readonly ItemDefinition[];

export type ItemId = (typeof ITEM_DEFINITIONS)[number]['id'];
