import type { FastifyInstance } from 'fastify';
import {
  definitionIdSchema,
  marketHistoryQuerySchema,
  marketOrderRequestSchema,
  type MarketHistoryResponse,
  type MarketOrderResponse,
  type MarketResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { getPriceHistory } from './prices';
import { getMarket, placeOrder } from './service';

/** Commodities market routes (spec 20.11). Anyone can look; an order takes a bank. */
export async function marketRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/market', async (request): Promise<MarketResponse> => {
    requireAuth(request);
    return getMarket(ctx, await currentWorld());
  });

  app.get<{ Params: { assetId: string } }>(
    '/api/market/:assetId/history',
    async (request): Promise<MarketHistoryResponse> => {
      requireAuth(request);
      const assetId = parseInput(definitionIdSchema, request.params.assetId);
      const { range } = parseInput(marketHistoryQuerySchema, request.query);
      return getPriceHistory(ctx, (await currentWorld()).id, assetId, range);
    },
  );

  app.post('/api/market/orders', async (request): Promise<MarketOrderResponse> => {
    const { player } = requireAuth(request);
    const order = parseInput(marketOrderRequestSchema, request.body);
    return placeOrder(ctx, await currentWorld(), player.id, order);
  });
}
