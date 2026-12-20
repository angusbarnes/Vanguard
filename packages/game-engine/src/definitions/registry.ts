import {
  abundanceGradeDefinitionSchema,
  resourceDefinitionSchema,
  terrainDefinitionSchema,
  type AbundanceGradeDefinition,
  type ResourceDefinition,
  type TerrainDefinition,
} from '@vanguard/shared';

/**
 * The set of raw definitions the engine operates on. Future milestones add
 * buildings, units and recipes here.
 */
export interface DefinitionSet {
  terrain: readonly TerrainDefinition[];
  resources: readonly ResourceDefinition[];
  abundanceGrades: readonly AbundanceGradeDefinition[];
}

/** Validated, indexed definitions. Rules look definitions up here by id. */
export interface DefinitionRegistry {
  terrain: ReadonlyMap<string, TerrainDefinition>;
  resources: ReadonlyMap<string, ResourceDefinition>;
  abundanceGrades: ReadonlyMap<string, AbundanceGradeDefinition>;
}

export class DefinitionValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid game definitions:\n- ${issues.join('\n- ')}`);
    this.name = 'DefinitionValidationError';
  }
}

/**
 * Validates every definition against its schema, checks for duplicate ids and
 * dangling cross-references, then indexes them by id.
 *
 * Runs at server/worker start-up so a bad data edit fails fast instead of
 * surfacing as a confusing rule error later.
 */
export function createDefinitionRegistry(set: DefinitionSet): DefinitionRegistry {
  const issues: string[] = [];

  const terrain = indexById('terrain', set.terrain, terrainDefinitionSchema, issues);
  const resources = indexById('resource', set.resources, resourceDefinitionSchema, issues);
  const abundanceGrades = indexById(
    'abundance grade',
    set.abundanceGrades,
    abundanceGradeDefinitionSchema,
    issues,
  );

  for (const t of terrain.values()) {
    for (const resourceId of t.naturalResources) {
      if (!resources.has(resourceId)) {
        issues.push(`terrain "${t.id}" references unknown resource "${resourceId}"`);
      }
    }
  }

  const ranks = new Set<number>();
  for (const grade of abundanceGrades.values()) {
    if (ranks.has(grade.rank)) {
      issues.push(`abundance grade rank ${grade.rank} is used more than once`);
    }
    ranks.add(grade.rank);
  }

  if (issues.length > 0) {
    throw new DefinitionValidationError(issues);
  }

  return { terrain, resources, abundanceGrades };
}

interface Parser<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { message: string } };
}

function indexById<T extends { id: string }>(
  kind: string,
  items: readonly T[],
  schema: Parser<T>,
  issues: string[],
): Map<string, T> {
  const map = new Map<string, T>();
  items.forEach((item, index) => {
    const result = schema.safeParse(item);
    if (!result.success) {
      issues.push(`${kind} #${index} is invalid: ${result.error.message}`);
      return;
    }
    if (map.has(result.data.id)) {
      issues.push(`duplicate ${kind} id "${result.data.id}"`);
      return;
    }
    map.set(result.data.id, result.data);
  });
  return map;
}
