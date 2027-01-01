import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  transactionsQuerySchema,
  type AccountResponse,
  type PlayerAssetsResponse,
  type GoodsTotalsResponse,
  type TransactionsResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { ensurePlayerAccount } from './accounts';
import { getAccount, getPlayerAssets, getGoodsTotals, getTransactions } from './service';

const accountParamsSchema = z.object({ id: z.string().uuid() });

/** Asset routes (spec 20.4). Players only ever see accounts they own. */
export async function assetRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/assets', async (request): Promise<PlayerAssetsResponse> => {
    const { player } = requireAuth(request);
    return getPlayerAssets(ctx, await currentWorld(), player.id);
  });

  app.get('/api/assets/accounts/:id', async (request): Promise<AccountResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(accountParamsSchema, request.params);
    return getAccount(ctx, player.id, id);
  });

  app.get('/api/assets/transactions', async (request): Promise<TransactionsResponse> => {
    const { player } = requireAuth(request);
    const query = parseInput(transactionsQuerySchema, request.query);
    const accountId = await ensurePlayerAccount(ctx, await currentWorld(), player.id);
    return getTransactions(ctx, player.id, accountId, query);
  });

  app.get('/api/assets/totals', async (request): Promise<GoodsTotalsResponse> => {
    const { player } = requireAuth(request);
    return getGoodsTotals(ctx, await currentWorld(), player.id);
  });
}
