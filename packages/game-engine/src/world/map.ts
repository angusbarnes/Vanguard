import type { DefinitionRegistry } from '../definitions/registry';

/**
 * In-memory representation of a world map (spec 6.1, 6.3): a rectangular grid
 * of terrain plus resource deposits. This is the common format between the
 * Tiled importer, the procedural generator and the database importer.
 */
export interface ResourceDeposit {
  x: number;
  y: number;
  resourceId: string;
  abundanceGradeId: string;
}

export interface WorldMap {
  width: number;
  height: number;
  /** Terrain definition id per tile, row-major: index = y * width + x. */
  terrain: string[];
  deposits: ResourceDeposit[];
}

export function tileIndex(width: number, x: number, y: number): number {
  return y * width + x;
}

export function isInBounds(map: { width: number; height: number }, x: number, y: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height
  );
}

export function terrainAt(map: WorldMap, x: number, y: number): string | undefined {
  return isInBounds(map, x, y) ? map.terrain[tileIndex(map.width, x, y)] : undefined;
}

export class WorldMapValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(
      `Invalid world map:\n- ${issues.slice(0, 20).join('\n- ')}${issues.length > 20 ? `\n- ...and ${issues.length - 20} more` : ''}`,
    );
    this.name = 'WorldMapValidationError';
  }
}

/**
 * Checks a map against the game definitions. Returns a list of problems
 * (empty when valid). Rules:
 * - dimensions are positive and the terrain array matches them;
 * - every tile has a known terrain;
 * - deposits are in bounds, reference known resources and grades, occur on a
 *   terrain that lists the resource in `naturalResources`, and there is at
 *   most one deposit of each resource per tile.
 */
export function validateWorldMap(map: WorldMap, registry: DefinitionRegistry): string[] {
  const issues: string[] = [];
  if (
    !Number.isInteger(map.width) ||
    !Number.isInteger(map.height) ||
    map.width < 1 ||
    map.height < 1
  ) {
    issues.push(`map dimensions must be positive integers (got ${map.width}x${map.height})`);
    return issues;
  }
  if (map.terrain.length !== map.width * map.height) {
    issues.push(`terrain has ${map.terrain.length} tiles, expected ${map.width * map.height}`);
    return issues;
  }

  map.terrain.forEach((terrainId, i) => {
    if (!registry.terrain.has(terrainId)) {
      issues.push(
        `tile (${i % map.width}, ${Math.floor(i / map.width)}) has unknown terrain "${terrainId}"`,
      );
    }
  });

  const seen = new Set<string>();
  for (const d of map.deposits) {
    const where = `deposit ${d.resourceId} at (${d.x}, ${d.y})`;
    if (!isInBounds(map, d.x, d.y)) {
      issues.push(`${where} is outside the map`);
      continue;
    }
    if (!registry.resources.has(d.resourceId)) issues.push(`${where} references unknown resource`);
    if (!registry.abundanceGrades.has(d.abundanceGradeId)) {
      issues.push(`${where} has unknown abundance grade "${d.abundanceGradeId}"`);
    }
    const terrain = registry.terrain.get(terrainAt(map, d.x, d.y) ?? '');
    if (terrain && !terrain.naturalResources.includes(d.resourceId)) {
      issues.push(`${where} is on ${terrain.id}, which cannot hold ${d.resourceId}`);
    }
    const key = `${d.x},${d.y},${d.resourceId}`;
    if (seen.has(key)) issues.push(`${where} is duplicated`);
    seen.add(key);
  }
  return issues;
}

/** Throws a WorldMapValidationError if the map is invalid. */
export function assertValidWorldMap(map: WorldMap, registry: DefinitionRegistry): void {
  const issues = validateWorldMap(map, registry);
  if (issues.length > 0) throw new WorldMapValidationError(issues);
}
