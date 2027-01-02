import type { FastifyInstance } from 'fastify';
import {
  buildingIdParamsSchema,
  collectRequestSchema,
  constructBuildingRequestSchema,
  moveStockRequestSchema,
  nameBuildingRequestSchema,
  ownBuildingsQuerySchema,
  setCropRequestSchema,
  setDefensiveRequestSchema,
  setLinksRequestSchema,
  setLogisticsRequestSchema,
  setRecipeRequestSchema,
  startJobRequestSchema,
  transferUnitsRequestSchema,
  type BuildingCommandResponse,
  type BuildingDetailResponse,
  type BuildingInventoryResponse,
  type BuildingListResponse,
  type CollectResponse,
  type ConstructBuildingResponse,
  type NameBuildingResponse,
  type OwnedBuildingResponse,
  type RemovalResponse,
  type TransferUnitsResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { setLinks } from '../logistics/links';
import { moveStock, setLogistics } from '../logistics/stock';
import { getWorldByKey } from '../world/service';
import { collectFromAllBuildings, collectFromBuilding } from './collection';
import { constructBuilding } from './construction';
import { repairBuilding } from './damage';
import { setDefensive } from './defence';
import { setRecipe, startJob } from './jobs';
import { nameBuilding } from './names';
import { setCrop } from './production';
import { cancelConstruction, dismantleBuilding } from './removal';
import { getBuilding, getBuildingInventory, listOwnedBuildings } from './service';
import { transferUnits } from './transfers';

/** Building routes (spec 20.3). */
export async function buildingRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/buildings', async (request): Promise<BuildingListResponse> => {
    const { player } = requireAuth(request);
    const { ids } = parseInput(ownBuildingsQuerySchema, request.query);
    return listOwnedBuildings(ctx, await currentWorld(), player.id, ids);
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
    return collectFromAllBuildings(ctx, await currentWorld(), player.id);
  });

  for (const [action, remove] of [
    ['cancel', cancelConstruction],
    ['dismantle', dismantleBuilding],
  ] as const) {
    app.post(`/api/buildings/:id/${action}`, async (request): Promise<RemovalResponse> => {
      const { player } = requireAuth(request);
      const { id } = parseInput(buildingIdParamsSchema, request.params);
      return remove(ctx, await currentWorld(), player.id, id);
    });
  }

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

  app.post('/api/buildings/:id/name', async (request): Promise<NameBuildingResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const { name } = parseInput(nameBuildingRequestSchema, request.body);
    return { building: await nameBuilding(ctx, await currentWorld(), player, id, name) };
  });

  app.post('/api/buildings/:id/repair', async (request): Promise<BuildingCommandResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    return repairBuilding(ctx, await currentWorld(), player.id, id);
  });

  app.post('/api/buildings/:id/defensive', async (request): Promise<OwnedBuildingResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const { defensive } = parseInput(setDefensiveRequestSchema, request.body);
    return { building: await setDefensive(ctx, await currentWorld(), player.id, id, defensive) };
  });

  app.post('/api/buildings/:id/crop', async (request): Promise<OwnedBuildingResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const { cropId } = parseInput(setCropRequestSchema, request.body);
    return { building: await setCrop(ctx, await currentWorld(), player.id, id, cropId) };
  });

  app.post('/api/buildings/:id/logistics', async (request): Promise<OwnedBuildingResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const input = parseInput(setLogisticsRequestSchema, request.body);
    return { building: await setLogistics(ctx, await currentWorld(), player.id, id, input) };
  });

  app.post('/api/buildings/:id/links', async (request): Promise<OwnedBuildingResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const input = parseInput(setLinksRequestSchema, request.body);
    return { building: await setLinks(ctx, await currentWorld(), player.id, id, input) };
  });

  app.post('/api/buildings/:id/stock', async (request): Promise<BuildingCommandResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const input = parseInput(moveStockRequestSchema, request.body);
    return moveStock(ctx, await currentWorld(), player.id, id, input);
  });

  // Manufacturing and recruitment.
  app.post('/api/buildings/:id/jobs', async (request, reply) => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const input = parseInput(startJobRequestSchema, request.body);
    const body: BuildingCommandResponse = await startJob(
      ctx,
      await currentWorld(),
      player.id,
      id,
      input,
    );
    return reply.status(201).send(body);
  });

  app.post('/api/buildings/:id/recipe', async (request): Promise<BuildingCommandResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const { recipeId } = parseInput(setRecipeRequestSchema, request.body);
    return setRecipe(ctx, await currentWorld(), player.id, id, recipeId);
  });

  app.post('/api/buildings/:id/transfer-units', async (request): Promise<TransferUnitsResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(buildingIdParamsSchema, request.params);
    const input = parseInput(transferUnitsRequestSchema, request.body);
    return transferUnits(ctx, await currentWorld(), player.id, id, input);
  });
}
