import type { TagDefinition } from '../schemas/definitions';

/**
 * Categories of goods (spec 9.7). A resource or item lists its tags, and whatever
 * needs goods can ask for a tag, written `#food`, instead of one of them.
 */
export const TAG_DEFINITIONS = [
  { id: 'food', name: 'Food', description: 'Whatever people eat.' },
  { id: 'animal_feed', name: 'Animal feed', description: 'Whatever chickens and cows eat.' },
] as const satisfies readonly TagDefinition[];
