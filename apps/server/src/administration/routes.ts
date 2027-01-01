import { readWorld, saveNow } from '../world/queue';
import type { FastifyInstance } from 'fastify';
import {
  adjustAssetsRequestSchema,
  definitionIdSchema,
  updateClockRequestSchema,
  updateCommodityRequestSchema,
  updateWorldSettingsRequestSchema,
  type AdminMarketResponse,
  type AssetBalances,
  type ClockState,
  type EconomyResponse,
  type WorldSettingsResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { adjustPlayerAssets } from '../assets/service';
import { requireAdmin } from '../authentication/routes';
import { getClockState, updateClock } from '../clock/service';
import type { AppContext } from '../context';
import { getAdminMarket, updateCommodity } from '../market/administration';
import { getWorldByKey } from '../world/service';
import { getEconomy } from './economy';
import { defaultWorldSettings, getWorldSettings, updateWorldSettings } from '../world/settings';

/**
 * Administration routes for testing the economy and for world settings (spec 22). The full
 * administration API and interface are in docs/backlog.md (T20).
 */
export async function adminRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/admin/clock', async (request): Promise<ClockState> => {
    requireAdmin(request);
    return getClockState(ctx, (await currentWorld()).id);
  });

  app.put('/api/admin/clock', async (request): Promise<ClockState> => {
    const { player } = requireAdmin(request);
    const change = parseInput(updateClockRequestSchema, request.body);
    const state = await updateClock(ctx, (await currentWorld()).id, change);
    request.log.info({ adminId: player.id, ...change }, 'Game clock changed');
    return state;
  });

  // A difference is a bug in the server. It goes on with what the database has.
  app.post('/api/admin/world/verify', async (request): Promise<{ differences: string[] }> => {
    requireAdmin(request);
    const differences = await readWorld(ctx, async () => {
      await saveNow(ctx);
      const found = await ctx.memory.compare(ctx.db);
      if (found.length > 0) ctx.memory.forget(); // Before anybody else has a turn.
      return found;
    });
    if (differences.length > 0) {
      request.log.error({ differences }, 'The world in memory differs from the database');
    }
    return { differences };
  });

  app.get('/api/admin/settings', async (request): Promise<WorldSettingsResponse> => {
    requireAdmin(request);
    const { id } = await currentWorld();
    return {
      settings: await getWorldSettings(ctx.db, ctx.definitions, id),
      defaults: defaultWorldSettings(ctx.definitions),
    };
  });

  app.put('/api/admin/settings', async (request): Promise<WorldSettingsResponse> => {
    const { player } = requireAdmin(request);
    const input = parseInput(updateWorldSettingsRequestSchema, request.body);
    const { id } = await currentWorld();
    const settings = await updateWorldSettings(ctx, id, player.id, input);
    request.log.info({ adminId: player.id, ...input }, 'World settings changed');
    return { settings, defaults: defaultWorldSettings(ctx.definitions) };
  });

  app.get('/api/admin/economy', async (request): Promise<EconomyResponse> => {
    requireAdmin(request);
    return getEconomy(ctx, await currentWorld());
  });

  app.get('/api/admin/market', async (request): Promise<AdminMarketResponse> => {
    requireAdmin(request);
    return getAdminMarket(ctx, await currentWorld());
  });

  app.put<{ Params: { assetId: string } }>(
    '/api/admin/market/:assetId',
    async (request): Promise<AdminMarketResponse> => {
      const { player } = requireAdmin(request);
      const assetId = parseInput(definitionIdSchema, request.params.assetId);
      const input = parseInput(updateCommodityRequestSchema, request.body);
      const market = await updateCommodity(ctx, await currentWorld(), player.id, assetId, input);
      request.log.info({ adminId: player.id, assetId, ...input }, 'Market changed');
      return market;
    },
  );

  app.post('/api/admin/assets/adjust', async (request): Promise<{ balances: AssetBalances }> => {
    const { player } = requireAdmin(request);
    const input = parseInput(adjustAssetsRequestSchema, request.body);
    return { balances: await adjustPlayerAssets(ctx, await currentWorld(), player.id, input) };
  });
}
