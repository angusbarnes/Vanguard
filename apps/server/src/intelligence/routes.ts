import type { FastifyInstance } from 'fastify';
import type { IntelligenceResponse } from '@vanguard/shared';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { gatherIntelligence } from './service';

/** What a player's radio towers have found out (spec 20.12). */
export async function intelligenceRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/api/intelligence', async (request): Promise<IntelligenceResponse> => {
    const { player } = requireAuth(request);
    return gatherIntelligence(ctx, await getWorldByKey(ctx.db, ctx.config.WORLD_KEY), player.id);
  });
}
