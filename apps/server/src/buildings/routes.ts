import type { FastifyInstance } from 'fastify';
import {
  buildingIdParamsSchema,
  collectAllRequestSchema,
  collectRequestSchema,
  constructBuildingRequestSchema,
  type BuildingDetailResponse,
  type BuildingInventoryResponse,
  type BuildingListResponse,
  type CollectResponse,
  type ConstructBuildingResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { collectFromAllBuildings, collectFromBuilding } from './collection';
import { constructBuilding } from './construction';
import { getBuilding, getBuildingInventory, listOwnedBuildings } from './service';

/** Building routes (spec 20.3). */
export async function buildingRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/buildings', async (request): Promise<BuildingListResponse> => {
    const { player } = requireAuth(request);
    return listOwnedBuildings(ctx, await currentWorld(), player.id);
  });

  app.post('/api/buildings', async (request, reply) => {
    const { player } = requireAuth(request);
    const input = parseInput(constructBuildingRequestSchema, request.body);
    const body: ConstructBuildingResponse = await constructBuilding(
      ctx,
      await currentWorld(),
      player.id,
      input,
    );
    return reply.status(201).send(body);
  });

  app.post('/api/buildings/collect-all', async (request): Promise<CollectResponse> => {
    const { player } = requireAuth(request);
    const input = parseInput(collectAllRequestSchema, request.body ?? {});
    return collectFromAllBuildings(ctx, await currentWorld(), player.id, input);
  });

  app.get('/api/buildings/:id', async (request): Promise<BuildingDetailResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    return getBuilding(ctx, await currentWorld(), player.id, id);
  });

  app.get('/api/buildings/:id/inventory', async (request): Promise<BuildingInventoryResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    return getBuildingInventory(ctx, await currentWorld(), player.id, id);
  });

  app.post('/api/buildings/:id/collect', async (request): Promise<CollectResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const { assets } = parseInput(collectRequestSchema, request.body ?? {});
    return collectFromBuilding(ctx, await currentWorld(), player.id, id, assets);
  });
}
