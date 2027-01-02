import { eq, sql } from 'drizzle-orm';
import { worldTiles, type DbExecutor } from '@vanguard/db';
import { Territory, toRuns, type DefinitionRegistry, type LandSource } from '@vanguard/game-engine';
import type { TerritoryOwner, TerritoryUpdate } from '@vanguard/shared';
import { statusAt, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { memoryOf } from '../world/memory';

/**
 * Whose land is whose, for the whole world (spec 6.4). The rules are in the
 * engine; this gives them the terrain and the buildings.
 *
 * Nothing of it is saved. It follows from the buildings, and is compared with
 * them whenever it is asked for, so it is right even after a command that was
 * refused, and after the world has been loaded again.
 */
export interface WorldLand {
  territory: Territory;
  owners: Map<string, TerritoryOwner>;
}

/** The land of each world that somebody has asked about. */
export type LandOfWorlds = Map<string, Promise<WorldLand>>;

/** Whether buildings of this type can hold land. */
export const canHoldLand = (definitions: DefinitionRegistry, buildingType: string | undefined) =>
  definitions.buildings.get(buildingType ?? '')?.territory !== undefined;

function sourceOf(
  definitions: DefinitionRegistry,
  b: BuildingRecord,
  now: number,
): LandSource | null {
  const definition = definitions.buildings.get(b.buildingType);
  if (!definition?.territory || statusAt(b, now) !== 'active') return null;
  if (b.damagedAt && !definition.worksWhileDamaged) return null;
  return {
    ...definition.territory,
    id: b.id,
    ownerId: b.ownerPlayerId,
    x: b.tileX,
    y: b.tileY,
    since: b.constructionCompletesAt.getTime(),
  };
}

/** The land of a world as it is now. Only within a turn. */
export async function loadLand(
  { db: database, definitions, land }: Pick<GameContext, 'db' | 'definitions' | 'land'>,
  db: DbExecutor,
  worldId: string,
  /** Game time, ms. */
  now: number,
): Promise<WorldLand> {
  const world = memoryOf(db).worlds.get(worldId);
  if (!world) throw new Error(`There is no world ${worldId}`);
  let loading = land.get(worldId);
  if (!loading) {
    loading = prepare(database, definitions, world);
    land.set(worldId, loading);
    loading.catch(() => land.delete(worldId));
  }
  const known = await loading;
  const sources: LandSource[] = [];
  for (const b of memoryOf(db).buildings.by('world', worldId)) {
    const source = sourceOf(definitions, b, now);
    if (!source) continue;
    sources.push(source);
    if (!known.owners.has(source.ownerId)) {
      const { ownerPlayerId: id, ownerName: name, ownerColour: colour } = b;
      known.owners.set(id, { id, name, colour });
    }
  }
  known.territory.update(sources);
  return known;
}

/** Reads the terrain, which never changes while a server runs: one byte for each tile. */
async function prepare(
  db: DbExecutor,
  definitions: DefinitionRegistry,
  { id, width, height }: { id: string; width: number; height: number },
): Promise<WorldLand> {
  const rows = await db
    .select({
      y: worldTiles.y,
      terrain: sql<string>`string_agg(${worldTiles.terrainId}, ',' order by ${worldTiles.x})`,
    })
    .from(worldTiles)
    .where(eq(worldTiles.worldId, id))
    .groupBy(worldTiles.y);
  const kinds = [...definitions.terrain.values()];
  const indexOf = new Map(kinds.map((t, i) => [t.id, i]));
  const tiles = new Uint8Array(width * height);
  for (const { y, terrain } of rows) {
    terrain.split(',').forEach((t, x) => (tiles[y * width + x] = indexOf.get(t) ?? 0));
  }
  const costs = kinds.map((t) => t.landCost);
  const costAt = (x: number, y: number) => costs[tiles[y * width + x]!]!;
  return { territory: new Territory({ width, height, costAt }), owners: new Map() };
}

/** What has changed after a version, as it is sent. Null if that is nothing. */
export function landSince(
  { territory, owners }: WorldLand,
  version: number,
  all: boolean,
): TerritoryUpdate | null {
  const zones = territory.changedSince(version);
  if (zones.length === 0 && !all) return null;
  const mentioned = new Set(zones.flatMap((z) => [...new Set(z.land)]).filter((n) => n > 0));
  const numbers = [...mentioned];
  const position = new Map(numbers.map((n, i) => [n, i + 1]));
  return {
    all,
    owners: numbers.map((n) => owners.get(territory.owners[n - 1]!)!),
    zones: zones.map(({ x, y, land }) => ({
      x,
      y,
      runs: toRuns(land.map((n) => position.get(n) ?? 0)),
    })),
  };
}
