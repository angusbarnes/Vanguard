import type { FastifyInstance } from 'fastify';
import {
  convoyScheduleParamsSchema,
  convoyRouteQuerySchema,
  convoyScheduleRequestSchema,
  goodsSourceChoiceSchema,
  sendConvoyRequestSchema,
  type ConvoyListResponse,
  type ConvoyResponse,
  type ConvoyRouteResponse,
  type ConvoyScheduleResponse,
  type GoodsSourceChoice,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { listConvoys, previewRoute, sendConvoy } from './convoys';
import { chooseGoodsSource } from './paying';
import { deleteSchedule, saveSchedule } from './schedules';

/** Convoys, and which store pays (spec 20.10). What concerns one warehouse is with the buildings. */
export async function logisticsRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/convoys', async (request): Promise<ConvoyListResponse> => {
    const { player } = requireAuth(request);
    return listConvoys(ctx, await currentWorld(), player.id);
  });

  app.get('/api/convoys/route', async (request): Promise<ConvoyRouteResponse> => {
    const { player } = requireAuth(request);
    const query = parseInput(convoyRouteQuerySchema, request.query);
    return previewRoute(ctx, await currentWorld(), player.id, query);
  });

  app.post('/api/convoys', async (request, reply) => {
    const { player } = requireAuth(request);
    const input = parseInput(sendConvoyRequestSchema, request.body);
    const body: ConvoyResponse = {
      convoy: await sendConvoy(ctx, await currentWorld(), player.id, input),
    };
    return reply.status(201).send(body);
  });

  app.post('/api/convoys/schedules', async (request, reply) => {
    const { player } = requireAuth(request);
    const input = parseInput(convoyScheduleRequestSchema, request.body);
    const body: ConvoyScheduleResponse = {
      schedule: await saveSchedule(ctx, await currentWorld(), player.id, null, input),
    };
    return reply.status(201).send(body);
  });

  app.put('/api/convoys/schedules/:id', async (request): Promise<ConvoyScheduleResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(convoyScheduleParamsSchema, request.params);
    const input = parseInput(convoyScheduleRequestSchema, request.body);
    return { schedule: await saveSchedule(ctx, await currentWorld(), player.id, id, input) };
  });

  app.delete('/api/convoys/schedules/:id', async (request, reply) => {
    const { player } = requireAuth(request);
    const { id } = parseInput(convoyScheduleParamsSchema, request.params);
    await deleteSchedule(ctx, await currentWorld(), player.id, id);
    return reply.status(204).send();
  });

  app.put('/api/stores/paying', async (request): Promise<GoodsSourceChoice> => {
    const { player } = requireAuth(request);
    const { goodsFrom } = parseInput(goodsSourceChoiceSchema, request.body);
    return chooseGoodsSource(ctx, await currentWorld(), player.id, goodsFrom);
  });
}
