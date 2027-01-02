import type { FastifyInstance } from 'fastify';
import {
  armyIdParamsSchema,
  armyRouteQuerySchema,
  bombardArmyRequestSchema,
  buildingOrderRequestSchema,
  createArmyRequestSchema,
  escortConvoyRequestSchema,
  moveArmyRequestSchema,
  nameArmyRequestSchema,
  pursueArmyRequestSchema,
  raidConvoyRequestSchema,
  setArmyStanceRequestSchema,
  setRaidingRequestSchema,
  transferArmyUnitsRequestSchema,
  type ArmyListResponse,
  type ArmyRouteResponse,
  type ArmyResponse,
  type StationArmyResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { nameArmy } from './names';
import {
  attackBuilding,
  bombardArmy,
  escortConvoyWith,
  listArmies,
  moveArmy,
  previewMarch,
  pursueArmy,
  raidConvoy,
  setRaiding,
  setStance,
  stationArmy,
  stopArmy,
} from './orders';
import { createArmy, transferArmyUnits } from './units';

/** Army routes (spec 20.6). */
export async function armyRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/armies', async (request): Promise<ArmyListResponse> => {
    const { player } = requireAuth(request);
    return { armies: await listArmies(ctx, await currentWorld(), player.id) };
  });

  app.get('/api/armies/routes', async (request): Promise<ArmyRouteResponse> => {
    const { player } = requireAuth(request);
    const query = parseInput(armyRouteQuerySchema, request.query);
    return previewMarch(ctx, await currentWorld(), player.id, query);
  });

  app.post('/api/armies', async (request, reply) => {
    const { player } = requireAuth(request);
    const input = parseInput(createArmyRequestSchema, request.body);
    const body: ArmyResponse = {
      army: await createArmy(ctx, await currentWorld(), player.id, input),
    };
    return reply.status(201).send(body);
  });

  app.post('/api/armies/transfer', async (request): Promise<ArmyListResponse> => {
    const { player } = requireAuth(request);
    const input = parseInput(transferArmyUnitsRequestSchema, request.body);
    const world = await currentWorld();
    await transferArmyUnits(ctx, world, player.id, input);
    return { armies: await listArmies(ctx, world, player.id) };
  });

  app.post('/api/armies/:id/move', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const destination = parseInput(moveArmyRequestSchema, request.body);
    return { army: await moveArmy(ctx, await currentWorld(), player.id, id, destination) };
  });

  app.post('/api/armies/:id/name', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const { name } = parseInput(nameArmyRequestSchema, request.body);
    return { army: await nameArmy(ctx, await currentWorld(), player.id, id, name) };
  });

  app.post('/api/armies/:id/pursue', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const { targetArmyId } = parseInput(pursueArmyRequestSchema, request.body);
    return { army: await pursueArmy(ctx, await currentWorld(), player.id, id, targetArmyId) };
  });

  app.post('/api/armies/:id/station', async (request): Promise<StationArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const { buildingId } = parseInput(buildingOrderRequestSchema, request.body);
    return stationArmy(ctx, await currentWorld(), player.id, id, buildingId);
  });

  app.post('/api/armies/:id/attack', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const { buildingId } = parseInput(buildingOrderRequestSchema, request.body);
    return { army: await attackBuilding(ctx, await currentWorld(), player.id, id, buildingId) };
  });

  app.post('/api/armies/:id/stance', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const { stance } = parseInput(setArmyStanceRequestSchema, request.body);
    return { army: await setStance(ctx, await currentWorld(), player.id, id, stance) };
  });

  app.post('/api/armies/:id/bombard', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const { target } = parseInput(bombardArmyRequestSchema, request.body);
    return { army: await bombardArmy(ctx, await currentWorld(), player.id, id, target) };
  });

  app.post('/api/armies/:id/raid', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const { convoyId } = parseInput(raidConvoyRequestSchema, request.body);
    return { army: await raidConvoy(ctx, await currentWorld(), player.id, id, convoyId) };
  });

  app.post('/api/armies/:id/escort', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const { convoyId } = parseInput(escortConvoyRequestSchema, request.body);
    return { army: await escortConvoyWith(ctx, await currentWorld(), player.id, id, convoyId) };
  });

  app.post('/api/armies/:id/raiding', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    const { raiding } = parseInput(setRaidingRequestSchema, request.body);
    return { army: await setRaiding(ctx, await currentWorld(), player.id, id, raiding) };
  });

  app.post('/api/armies/:id/stop', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(armyIdParamsSchema, request.params);
    return { army: await stopArmy(ctx, await currentWorld(), player.id, id) };
  });
}
