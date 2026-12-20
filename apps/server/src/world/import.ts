import { eq } from 'drizzle-orm';
import { tileResourceDeposits, worlds, worldTiles, type Database } from '@vanguard/db';
import {
  assertValidWorldMap,
  tileIndex,
  type DefinitionRegistry,
  type WorldMap,
} from '@vanguard/game-engine';

const INSERT_CHUNK = 1000;

export interface ImportWorldOptions {
  key: string;
  name: string;
  map: WorldMap;
  configuration?: Record<string, unknown>;
  /**
   * Replace an existing world with the same key. Deletes the old world and
   * (by cascade) its tiles and deposits. Development tool only: once worlds
   * hold player state (buildings, armies), replacing must be refused or
   * migrated instead. See spec 6.6.
   */
  replace?: boolean;
}

export class WorldExistsError extends Error {
  constructor(key: string) {
    super(`World "${key}" already exists. Use --replace to overwrite it (development only).`);
    this.name = 'WorldExistsError';
  }
}

/**
 * Writes a validated WorldMap into the database in one transaction: either
 * the whole world is imported or nothing is.
 */
export async function importWorldMap(
  db: Database,
  registry: DefinitionRegistry,
  options: ImportWorldOptions,
): Promise<{ worldId: string; tiles: number; deposits: number }> {
  const { key, name, map } = options;
  assertValidWorldMap(map, registry);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: worlds.id })
      .from(worlds)
      .where(eq(worlds.key, key))
      .for('update');
    if (existing) {
      if (!options.replace) throw new WorldExistsError(key);
      await tx.delete(worlds).where(eq(worlds.id, existing.id));
    }

    const [world] = await tx
      .insert(worlds)
      .values({
        key,
        name,
        width: map.width,
        height: map.height,
        configuration: options.configuration ?? {},
      })
      .returning({ id: worlds.id });
    if (!world) throw new Error('World insert returned no row');

    // Insert tiles in chunks, remembering each tile's generated id.
    const tileIds = new Array<number>(map.width * map.height);
    const tileRows = map.terrain.map((terrainId, i) => ({
      worldId: world.id,
      x: i % map.width,
      y: Math.floor(i / map.width),
      terrainId,
    }));
    for (let i = 0; i < tileRows.length; i += INSERT_CHUNK) {
      const inserted = await tx
        .insert(worldTiles)
        .values(tileRows.slice(i, i + INSERT_CHUNK))
        .returning({ id: worldTiles.id, x: worldTiles.x, y: worldTiles.y });
      for (const row of inserted) tileIds[tileIndex(map.width, row.x, row.y)] = row.id;
    }

    const depositRows = map.deposits.map((d) => {
      const tileId = tileIds[tileIndex(map.width, d.x, d.y)];
      if (tileId === undefined) throw new Error(`No tile for deposit at (${d.x}, ${d.y})`);
      return { tileId, resourceId: d.resourceId, abundanceGradeId: d.abundanceGradeId };
    });
    for (let i = 0; i < depositRows.length; i += INSERT_CHUNK) {
      await tx.insert(tileResourceDeposits).values(depositRows.slice(i, i + INSERT_CHUNK));
    }

    return { worldId: world.id, tiles: tileRows.length, deposits: depositRows.length };
  });
}
