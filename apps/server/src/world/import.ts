import { eq } from 'drizzle-orm';
import {
  assetTransactions,
  tileResourceDeposits,
  worlds,
  worldTiles,
  type Database,
} from '@vanguard/db';
import {
  assertValidWorldMap,
  tileIndex,
  type DefinitionRegistry,
  type WorldMap,
} from '@vanguard/game-engine';
import { systemWallClock } from '../clock/wall-clock';
import { initialiseWorldState } from './state';

const INSERT_CHUNK = 1000;

export interface ImportWorldOptions {
  key: string;
  name: string;
  map: WorldMap;
  configuration?: Record<string, unknown>;
  /**
   * Replace an existing world with the same key. Deletes the old world and
   * (by cascade) its tiles and deposits. Refused once anyone has played in
   * the world. See spec 6.6.
   */
  replace?: boolean;
  /** Game speed the new world's clock starts with. */
  initialGameSpeed?: number;
  /** Real time at which the new world's clock starts. */
  startedAt?: Date;
}

export class WorldExistsError extends Error {
  constructor(key: string) {
    super(`World "${key}" already exists. Use --replace to overwrite it (development only).`);
    this.name = 'WorldExistsError';
  }
}

export class WorldInUseError extends Error {
  constructor(key: string) {
    super(
      `World "${key}" contains player assets and cannot be replaced. ` +
        'To start over in development, recreate the database: "docker compose down -v", ' +
        '"docker compose up -d db", "pnpm db:migrate", "pnpm db:seed" (this deletes all accounts).',
    );
    this.name = 'WorldInUseError';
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
      const [played] = await tx
        .select({ id: assetTransactions.id })
        .from(assetTransactions)
        .where(eq(assetTransactions.worldId, existing.id))
        .limit(1);
      if (played) throw new WorldInUseError(key);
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

    await initialiseWorldState(tx, registry, {
      worldId: world.id,
      realNow: options.startedAt ?? systemWallClock.now(),
      gameSpeed: options.initialGameSpeed ?? 1,
    });

    return { worldId: world.id, tiles: tileRows.length, deposits: depositRows.length };
  });
}
