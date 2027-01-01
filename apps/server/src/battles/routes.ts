import type { FastifyInstance } from 'fastify';
import {
  battleIdParamsSchema,
  battlesQuerySchema,
  joinBattleRequestSchema,
  type ArmyResponse,
  type BattleDetailResponse,
  type BattleListResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { joinBattle } from '../armies/orders';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { getBattle, getBattles, honorGrave, listBattles } from './service';

/** Battle routes (spec 20.7). Retreating is a move order: see the army routes. */
export async function battleRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/battles', async (request): Promise<BattleListResponse> => {
    const { player } = requireAuth(request);
    const { ids } = parseInput(battlesQuerySchema, request.query);
    const world = await currentWorld();
    return {
      battles: ids
        ? await getBattles(ctx.db, world, player.id, ids)
        : await listBattles(ctx.db, world, player.id),
    };
  });

  app.get('/api/battles/:id', async (request): Promise<BattleDetailResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(battleIdParamsSchema, request.params);
    return getBattle(ctx.db, await currentWorld(), player.id, id);
  });

  app.post('/api/battles/:id/honor', async (request, reply) => {
    const { player } = requireAuth(request);
    const { id } = parseInput(battleIdParamsSchema, request.params);
    await honorGrave(ctx, await currentWorld(), player.id, id);
    return reply.status(204).send();
  });

  app.post('/api/battles/:id/join', async (request): Promise<ArmyResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(battleIdParamsSchema, request.params);
    const input = parseInput(joinBattleRequestSchema, request.body);
    return { army: await joinBattle(ctx, await currentWorld(), player.id, id, input) };
  });
}
