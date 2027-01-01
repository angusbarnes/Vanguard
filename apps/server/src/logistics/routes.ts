import type { FastifyInstance } from 'fastify';
import {
  goodsSourceChoiceSchema,
  sendConvoyRequestSchema,
  type ConvoyListResponse,
  type ConvoyResponse,
  type GoodsSourceChoice,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { listConvoys, sendConvoy } from './convoys';
import { chooseGoodsSource } from './paying';

/** Convoys, and which store pays (spec 20.10). What concerns one warehouse is with the buildings. */
export async function logisticsRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/convoys', async (request): Promise<ConvoyListResponse> => {
    const { player } = requireAuth(request);
    return { convoys: await listConvoys(ctx, await currentWorld(), player.id) };
  });

  app.post('/api/convoys', async (request, reply) => {
    const { player } = requireAuth(request);
    const input = parseInput(sendConvoyRequestSchema, request.body);
    const body: ConvoyResponse = {
      convoy: await sendConvoy(ctx, await currentWorld(), player.id, input),
    };
    return reply.status(201).send(body);
  });

  app.put('/api/stores/paying', async (request): Promise<GoodsSourceChoice> => {
    const { player } = requireAuth(request);
    const { goodsFrom } = parseInput(goodsSourceChoiceSchema, request.body);
    return chooseGoodsSource(ctx, await currentWorld(), player.id, goodsFrom);
  });
}
