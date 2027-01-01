import type { FastifyInstance } from 'fastify';
import {
  chunksQuerySchema,
  tileBoundsQuerySchema,
  tileCoordinateParamsSchema,
  worldBuildingsQuerySchema,
  type ClaimsResponse,
  type ClockTimeline,
  type PublicBuildingListResponse,
  type TileDetail,
  type WorldChunksResponse,
  type WorldOverview,
  type WorldSummary,
  type WorldTilesResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import { listPublicBuildings } from '../buildings/service';
import { getClockState, getClockTimeline } from '../clock/service';
import { getClaims } from '../visibility/claims';
import type { AppContext } from '../context';
import {
  getChunk,
  getTileDetail,
  getWorldByKey,
  getWorldOverview,
  getWorldTiles,
  resolveBounds,
} from './service';

/**
 * World routes (spec 20.2). All require a logged-in player. Territory claim
 * routes are not implemented yet (see spec 30.1).
 */
export async function worldRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;

  app.get('/api/world', async (request) => {
    requireAuth(request);
    const world = await getWorldByKey(db, config.WORLD_KEY);
    const body: WorldSummary = {
      id: world.id,
      key: world.key,
      name: world.name,
      width: world.width,
      height: world.height,
      clock: await getClockState(ctx, world.id),
    };
    return body;
  });

  app.get('/api/world/timeline', async (request): Promise<ClockTimeline> => {
    requireAuth(request);
    return getClockTimeline(ctx, (await getWorldByKey(db, config.WORLD_KEY)).id);
  });

  app.get('/api/world/tiles', async (request) => {
    requireAuth(request);
    const query = parseInput(tileBoundsQuerySchema, request.query);
    const world = await getWorldByKey(db, config.WORLD_KEY);
    const body: WorldTilesResponse = await getWorldTiles(db, world.id, resolveBounds(world, query));
    return body;
  });

  app.get('/api/world/overview', async (request): Promise<WorldOverview> => {
    requireAuth(request);
    return getWorldOverview(db, await getWorldByKey(db, config.WORLD_KEY));
  });

  app.get('/api/world/chunks', async (request): Promise<WorldChunksResponse> => {
    requireAuth(request);
    const { at } = parseInput(chunksQuerySchema, request.query);
    const world = await getWorldByKey(db, config.WORLD_KEY);
    return { chunks: await Promise.all(at.map((c) => getChunk(db, world, c))) };
  });

  app.get('/api/world/buildings', async (request) => {
    requireAuth(request);
    const { owner, ...area } = parseInput(worldBuildingsQuerySchema, request.query);
    const world = await getWorldByKey(db, config.WORLD_KEY);
    const bounds = resolveBounds(world, area, Infinity);
    const body: PublicBuildingListResponse = {
      buildings: await listPublicBuildings(ctx, world.id, bounds, owner),
    };
    return body;
  });

  app.get('/api/world/claims', async (request): Promise<ClaimsResponse> => {
    requireAuth(request);
    return getClaims(ctx, await getWorldByKey(db, config.WORLD_KEY));
  });

  app.get('/api/world/tiles/:x/:y', async (request) => {
    requireAuth(request);
    const { x, y } = parseInput(tileCoordinateParamsSchema, request.params);
    const world = await getWorldByKey(db, config.WORLD_KEY);
    const tile = await getTileDetail(db, world, x, y);
    const [building] = await listPublicBuildings(ctx, world.id, { x, y, width: 1, height: 1 });
    const body: TileDetail = { ...tile, building: building ?? null };
    return body;
  });
}
