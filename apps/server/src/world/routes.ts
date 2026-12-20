import type { FastifyInstance } from 'fastify';
import {
  tileBoundsQuerySchema,
  tileCoordinateParamsSchema,
  type TileDetail,
  type WorldSummary,
  type WorldTilesResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getTileDetail, getWorldByKey, getWorldTiles, resolveBounds } from './service';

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
      serverTime: new Date().toISOString(),
    };
    return body;
  });

  app.get('/api/world/tiles', async (request) => {
    requireAuth(request);
    const query = parseInput(tileBoundsQuerySchema, request.query);
    const world = await getWorldByKey(db, config.WORLD_KEY);
    const body: WorldTilesResponse = await getWorldTiles(db, world.id, resolveBounds(world, query));
    return body;
  });

  app.get('/api/world/tiles/:x/:y', async (request) => {
    requireAuth(request);
    const { x, y } = parseInput(tileCoordinateParamsSchema, request.params);
    const world = await getWorldByKey(db, config.WORLD_KEY);
    const body: TileDetail = await getTileDetail(db, world, x, y);
    return body;
  });
}
