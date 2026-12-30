import type { UnitDefinition } from '../schemas/definitions';

/**
 * Military units (spec 12.1). A unit's id is also the id of its fungible asset.
 * The statistics are provisional; movement (M5) and combat (M6) will use them.
 */
export const UNIT_DEFINITIONS = [
  {
    id: 'infantry',
    name: 'Infantry',
    description: 'General-purpose soldiers. Cheap and quick to recruit.',
    health: 10,
    attack: 4,
    defence: 5,
    mobility: 1,
    siegePower: 1,
    capturable: false,
  },
  {
    id: 'cavalry',
    name: 'Cavalry',
    description: 'Fast, hard-hitting riders that are weaker in defence.',
    health: 12,
    attack: 6,
    defence: 3,
    mobility: 1.8,
    siegePower: 1,
    capturable: false,
  },
  {
    id: 'tank',
    name: 'Tank',
    description: 'Slow and heavily armoured, with the power to break sieges.',
    health: 60,
    attack: 30,
    defence: 25,
    mobility: 0.7,
    siegePower: 12,
    capturable: true,
  },
] as const satisfies readonly UnitDefinition[];

export type UnitId = (typeof UNIT_DEFINITIONS)[number]['id'];
