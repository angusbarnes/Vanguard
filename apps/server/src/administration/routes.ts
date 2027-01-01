import type { FastifyInstance } from 'fastify';
import {
  adjustAssetsRequestSchema,
  updateClockRequestSchema,
  updateWorldSettingsRequestSchema,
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

  app.post('/api/admin/assets/adjust', async (request): Promise<{ balances: AssetBalances }> => {
    const { player } = requireAdmin(request);
    const input = parseInput(adjustAssetsRequestSchema, request.body);
    return { balances: await adjustPlayerAssets(ctx, await currentWorld(), player.id, input) };
  });
}
