import { and, asc, between, eq } from 'drizzle-orm';
import {
  tileResourceDeposits,
  worlds,
  worldTiles,
  type DbExecutor,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import {
  MAX_TILE_REQUEST_AREA,
  type TileBounds,
  type TileDetail,
  type WorldTilesResponse,
} from '@vanguard/shared';
import { AppError } from '../api/errors';

export async function findWorldByKey(db: DbExecutor, key: string): Promise<WorldRow | undefined> {
  const [world] = await db.select().from(worlds).where(eq(worlds.key, key)).limit(1);
  return world;
}

/** Loads the world the server is configured to host (spec 18.2: one world in the MVP). */
export async function getWorldByKey(db: DbExecutor, key: string): Promise<WorldRow> {
  const world = await findWorldByKey(db, key);
  if (!world) {
    throw new AppError(
      503,
      'WORLD_NOT_AVAILABLE',
      `World "${key}" has not been imported. Run "pnpm db:seed" or "pnpm world:import".`,
    );
  }
  return world;
}

/**
 * Commands take turns, one per world: everything about buildings, research,
 * armies and battles. Always the first lock of a transaction, so that nobody
 * waits in a circle.
 */
export async function lockWorld(
  tx: Transaction,
  worldId: string,
): Promise<{ militaryUpdatedAt: Date | null }> {
  const [world] = await tx
    .select({ militaryUpdatedAt: worlds.militaryUpdatedAt })
    .from(worlds)
    .where(eq(worlds.id, worldId))
    .for('no key update');
  if (!world) throw new Error(`World ${worldId} does not exist`);
  return world;
}

/**
 * Clamps a requested bounding box to the world. Missing values default to the
 * whole world; a box entirely outside the world is an error.
 */
export function resolveBounds(
  world: { width: number; height: number },
  query: Partial<TileBounds>,
): TileBounds {
  const x = query.x ?? 0;
  const y = query.y ?? 0;
  if (x >= world.width || y >= world.height) {
    throw new AppError(400, 'BOUNDS_OUTSIDE_WORLD', 'The requested area is outside the world.');
  }
  const width = Math.min(query.width ?? world.width, world.width - x);
  const height = Math.min(query.height ?? world.height, world.height - y);
  if (width * height > MAX_TILE_REQUEST_AREA) {
    throw new AppError(
      400,
      'BOUNDS_TOO_LARGE',
      `At most ${MAX_TILE_REQUEST_AREA} tiles can be requested at once.`,
    );
  }
  return { x, y, width, height };
}

/** Compact terrain + deposit snapshot for a rectangle of the world (spec 20.2). */
export async function getWorldTiles(
  db: DbExecutor,
  worldId: string,
  bounds: TileBounds,
): Promise<WorldTilesResponse> {
  const inBounds = and(
    eq(worldTiles.worldId, worldId),
    between(worldTiles.x, bounds.x, bounds.x + bounds.width - 1),
    between(worldTiles.y, bounds.y, bounds.y + bounds.height - 1),
  );

  const [tiles, deposits] = await Promise.all([
    db
      .select({ x: worldTiles.x, y: worldTiles.y, terrainId: worldTiles.terrainId })
      .from(worldTiles)
      .where(inBounds),
    db
      .select({
        x: worldTiles.x,
        y: worldTiles.y,
        resourceId: tileResourceDeposits.resourceId,
        abundanceGradeId: tileResourceDeposits.abundanceGradeId,
      })
      .from(tileResourceDeposits)
      .innerJoin(worldTiles, eq(worldTiles.id, tileResourceDeposits.tileId))
      .where(inBounds)
      .orderBy(asc(worldTiles.y), asc(worldTiles.x), asc(tileResourceDeposits.resourceId)),
  ]);

  const terrainPalette: string[] = [];
  const paletteIndex = new Map<string, number>();
  const terrain = new Array<number>(bounds.width * bounds.height).fill(-1);
  for (const tile of tiles) {
    let index = paletteIndex.get(tile.terrainId);
    if (index === undefined) {
      index = terrainPalette.push(tile.terrainId) - 1;
      paletteIndex.set(tile.terrainId, index);
    }
    terrain[(tile.y - bounds.y) * bounds.width + (tile.x - bounds.x)] = index;
  }

  return { bounds, terrainPalette, terrain, deposits };
}

export async function getTileDetail(
  db: DbExecutor,
  world: WorldRow,
  x: number,
  y: number,
): Promise<Omit<TileDetail, 'building'>> {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) {
    throw new AppError(404, 'TILE_NOT_FOUND', `There is no tile at (${x}, ${y}).`);
  }
  const [tile] = await db
    .select({ id: worldTiles.id, terrainId: worldTiles.terrainId })
    .from(worldTiles)
    .where(and(eq(worldTiles.worldId, world.id), eq(worldTiles.x, x), eq(worldTiles.y, y)))
    .limit(1);
  if (!tile) throw new AppError(404, 'TILE_NOT_FOUND', `There is no tile at (${x}, ${y}).`);

  const deposits = await db
    .select({
      resourceId: tileResourceDeposits.resourceId,
      abundanceGradeId: tileResourceDeposits.abundanceGradeId,
    })
    .from(tileResourceDeposits)
    .where(eq(tileResourceDeposits.tileId, tile.id))
    .orderBy(asc(tileResourceDeposits.resourceId));

  return { x, y, terrainId: tile.terrainId, deposits };
}
