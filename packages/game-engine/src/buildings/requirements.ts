import type { BuildingDefinition } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';

/** What a player has, as far as the requirements of a new building are concerned. */
export interface BuilderStanding {
  /** Research the player has completed. */
  research: ReadonlySet<string>;
  /** Every standing building of the player, finished or not. */
  buildings: readonly { type: string; finished: boolean; population: number }[];
  /** How many of this type stand in the world, whoever owns them. */
  inWorld: number;
}

export type RequirementErrorCode =
  'LIMIT_REACHED' | 'RESEARCH_REQUIRED' | 'BUILDING_REQUIRED' | 'PEOPLE_REQUIRED';

export interface UnmetRequirement {
  code: RequirementErrorCode;
  message: string;
}

/** The first thing that keeps the player from ordering this building, if anything does. */
export function unmetRequirement(
  registry: DefinitionRegistry,
  definition: BuildingDefinition,
  standing: BuilderStanding,
): UnmetRequirement | null {
  const { perWorld = Infinity, perPlayer = Infinity } = definition.limit ?? {};
  if (standing.inWorld >= perWorld) {
    const message =
      perWorld === 1
        ? `There can only be one ${definition.name} in the world, and it is taken.`
        : `There are ${perWorld} in the world already.`;
    return { code: 'LIMIT_REACHED', message };
  }
  if (countAfter(definition, standing) > perPlayer) {
    const message =
      perPlayer === 1
        ? `You can only have one ${definition.name}.`
        : `You can only have ${perPlayer} of these.`;
    return { code: 'LIMIT_REACHED', message };
  }
  const { requiresResearch, requiresBuilding } = definition.construction;
  if (requiresResearch && !standing.research.has(requiresResearch)) {
    const name = registry.research.get(requiresResearch)?.name ?? requiresResearch;
    return { code: 'RESEARCH_REQUIRED', message: `Research ${name} first.` };
  }
  if (
    requiresBuilding &&
    !standing.buildings.some((b) => b.type === requiresBuilding && b.finished)
  ) {
    const name = registry.buildings.get(requiresBuilding)?.name ?? requiresBuilding;
    return { code: 'BUILDING_REQUIRED', message: `You need a finished ${name} first.` };
  }
  if (definition.peopleRequired) {
    const people = standing.buildings.reduce((sum, b) => sum + b.population, 0);
    const needed = definition.peopleRequired * countAfter(definition, standing);
    if (people < needed) {
      return {
        code: 'PEOPLE_REQUIRED',
        message: `${needed - people} more people must be housed first.`,
      };
    }
  }
  return null;
}

const countAfter = (definition: BuildingDefinition, standing: BuilderStanding): number =>
  standing.buildings.filter((b) => b.type === definition.id).length + 1;
