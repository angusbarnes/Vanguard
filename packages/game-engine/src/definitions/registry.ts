import {
  abundanceGradeDefinitionSchema,
  buildingDefinitionSchema,
  gameConfigSchema,
  resourceDefinitionSchema,
  terrainDefinitionSchema,
  type AbundanceGradeDefinition,
  type BuildingDefinition,
  type GameConfig,
  type ResourceDefinition,
  type TerrainDefinition,
} from '@vanguard/shared';

/**
 * The set of raw definitions the engine operates on. Future milestones add
 * units, recipes and research here.
 */
export interface DefinitionSet {
  terrain: readonly TerrainDefinition[];
  resources: readonly ResourceDefinition[];
  abundanceGrades: readonly AbundanceGradeDefinition[];
  buildings: readonly BuildingDefinition[];
  config: GameConfig;
}

/** Validated, indexed definitions. Rules look definitions up here by id. */
export interface DefinitionRegistry {
  terrain: ReadonlyMap<string, TerrainDefinition>;
  resources: ReadonlyMap<string, ResourceDefinition>;
  abundanceGrades: ReadonlyMap<string, AbundanceGradeDefinition>;
  buildings: ReadonlyMap<string, BuildingDefinition>;
  config: GameConfig;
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

  const buildings = indexById('building', set.buildings, buildingDefinitionSchema, issues);
  for (const b of buildings.values()) issues.push(...checkBuilding(b, terrain, resources));

  const config = gameConfigSchema.safeParse(set.config);
  if (!config.success) issues.push(`game config is invalid: ${config.error.message}`);
  for (const id of Object.keys(set.config.startingGrant)) {
    if (!resources.has(id)) issues.push(`starting grant references unknown resource "${id}"`);
  }

  if (issues.length > 0) {
    throw new DefinitionValidationError(issues);
  }

  return { terrain, resources, abundanceGrades, buildings, config: set.config };
}

function checkBuilding(
  b: BuildingDefinition,
  terrain: ReadonlyMap<string, TerrainDefinition>,
  resources: ReadonlyMap<string, ResourceDefinition>,
): string[] {
  const issues: string[] = [];
  const where = `building "${b.id}"`;
  // Buildings and resources are both asset definitions, which share one id space.
  if (resources.has(b.id)) issues.push(`${where} has the same id as a resource`);

  for (const id of b.placement.terrain) {
    const t = terrain.get(id);
    if (!t) issues.push(`${where} references unknown terrain "${id}"`);
    else if (t.constructionPolicy === 'none') {
      issues.push(`${where} lists terrain "${id}", where nothing can be built`);
    }
  }
  const worked = b.placement.deposit?.resources ?? [];
  const produced = Object.keys(b.production?.baseRatePerHour ?? {});
  for (const id of new Set([...worked, ...produced, ...Object.keys(b.construction.cost)])) {
    if (!resources.has(id)) issues.push(`${where} references unknown resource "${id}"`);
  }
  // Production output is whatever deposit the building works, so the lists must agree.
  if ([...worked].sort().join() !== [...produced].sort().join()) {
    issues.push(`${where} must have a production rate for exactly the resources it extracts`);
  }
  return issues;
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
