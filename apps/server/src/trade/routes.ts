import type { FastifyInstance } from 'fastify';
import {
  acceptTradeRequestSchema,
  createTradeOrderRequestSchema,
  createTradeRequestSchema,
  tradeIdParamsSchema,
  type TradeOrderListResponse,
  type PlayerListResponse,
  type TradeListResponse,
  type TradeResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { ensurePlayerAccount } from '../assets/accounts';
import { cancelTradeOrder, createTradeOrder, listTradeOrders } from './orders';
import { acceptTrade, closeTrade, createTrade } from './service';
import { listPlayers, listTrades } from './views';

/** Trading routes (spec 20.5). */
export async function tradeRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);
  /** The caller, who has joined the world by the time this returns. */
  const inWorld = async (playerId: string) => {
    const world = await currentWorld();
    await ensurePlayerAccount(ctx, world, playerId);
    return world;
  };

  app.get('/api/players', async (request): Promise<PlayerListResponse> => {
    const { player } = requireAuth(request);
    return { players: await listPlayers(ctx, await inWorld(player.id), player.id) };
  });

  app.get('/api/trades', async (request): Promise<TradeListResponse> => {
    const { player } = requireAuth(request);
    return { trades: await listTrades(ctx, await inWorld(player.id), player.id) };
  });

  app.post('/api/trades', async (request): Promise<TradeResponse> => {
    const { player } = requireAuth(request);
    const body = parseInput(createTradeRequestSchema, request.body);
    return { trade: await createTrade(ctx, await inWorld(player.id), player.id, body) };
  });

  app.get('/api/trade-orders', async (request): Promise<TradeOrderListResponse> => {
    const { player } = requireAuth(request);
    return { orders: await listTradeOrders(ctx, await inWorld(player.id), player.id) };
  });

  app.post('/api/trade-orders', async (request, reply) => {
    const { player } = requireAuth(request);
    const body = parseInput(createTradeOrderRequestSchema, request.body);
    await createTradeOrder(ctx, await inWorld(player.id), player.id, body);
    return reply.status(201).send({ ok: true });
  });

  app.delete('/api/trade-orders/:id', async (request, reply) => {
    const { player } = requireAuth(request);
    const { id } = parseInput(tradeIdParamsSchema, request.params);
    await cancelTradeOrder(ctx, await inWorld(player.id), player.id, id);
    return reply.status(204).send();
  });

  app.post('/api/trades/:id/accept', async (request): Promise<TradeResponse> => {
    const { player } = requireAuth(request);
    const { id } = parseInput(tradeIdParamsSchema, request.params);
    const body = parseInput(acceptTradeRequestSchema, request.body ?? {});
    return { trade: await acceptTrade(ctx, await inWorld(player.id), player.id, id, body) };
  });

  for (const [action, how] of [
    ['cancel', 'cancelled'],
    ['decline', 'declined'],
  ] as const) {
    app.post(`/api/trades/:id/${action}`, async (request): Promise<TradeResponse> => {
      const { player } = requireAuth(request);
      const { id } = parseInput(tradeIdParamsSchema, request.params);
      return { trade: await closeTrade(ctx, await inWorld(player.id), player.id, id, how) };
    });
  }
}
