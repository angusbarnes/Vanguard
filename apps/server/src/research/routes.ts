import type { FastifyInstance } from 'fastify';
import {
  startResearchRequestSchema,
  type ResearchResponse,
  type StartResearchResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { getResearch, startResearch } from './service';

/** Research routes (spec 20.8). */
export async function researchRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/research', async (request): Promise<ResearchResponse> => {
    const { player } = requireAuth(request);
    return getResearch(ctx, await currentWorld(), player.id);
  });

  app.post('/api/research/start', async (request, reply) => {
    const { player } = requireAuth(request);
    const { researchId, buy } = parseInput(startResearchRequestSchema, request.body);
    const body: StartResearchResponse = await startResearch(
      ctx,
      await currentWorld(),
      player.id,
      researchId,
      buy,
    );
    return reply.status(201).send(body);
  });
}
