import type { TagDefinition } from '../schemas/definitions';

/**
 * Categories of goods and buildings (spec 9.7). A resource or item lists its tags, and whatever
 * needs goods can ask for a tag, written `#food`, instead of one of them. Types of
 * building can have tags too, which auras refer to (spec 7.6).
 */
export const TAG_DEFINITIONS = [
  { id: 'food', name: 'Food', description: 'Whatever people eat.' },
  { id: 'animal_feed', name: 'Animal feed', description: 'Whatever chickens and cows eat.' },
  { id: 'agriculture', name: 'Farms', description: 'Buildings that grow crops.' },
  { id: 'industry', name: 'Industry', description: 'Buildings that manufacture things.' },
] as const satisfies readonly TagDefinition[];
