import type { TrophyDefinition } from '../schemas/definitions';

/**
 * Trophies (spec 14.7): unique assets for the victors of a battle. Which kind a
 * battle gives is random. Each one also carries the story of its battle.
 */
export const TROPHY_DEFINITIONS = [
  {
    id: 'victory_medal',
    name: 'Victory Medal',
    description: 'Struck in gold for the victors of a battle.',
  },
  {
    id: 'victory_cup',
    name: 'Victory Cup',
    description: 'Raised by the victors of a battle, and rarely washed.',
  },
  {
    id: 'captured_standard',
    name: 'Captured Standard',
    description: 'The colours of the defeated, a little torn.',
  },
] as const satisfies readonly TrophyDefinition[];
