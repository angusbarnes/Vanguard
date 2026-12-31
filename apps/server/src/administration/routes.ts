import type { FastifyInstance } from 'fastify';
import {
  adjustAssetsRequestSchema,
  updateClockRequestSchema,
  type AssetBalances,
  type ClockState,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { adjustPlayerAssets } from '../assets/service';
import { requireAdmin } from '../authentication/routes';
import { getClockState, updateClock } from '../clock/service';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';

/**
 * Administration routes needed for testing the economy (spec 22). The full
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

  app.post('/api/admin/assets/adjust', async (request): Promise<{ balances: AssetBalances }> => {
    const { player } = requireAdmin(request);
    const input = parseInput(adjustAssetsRequestSchema, request.body);
    return { balances: await adjustPlayerAssets(ctx, await currentWorld(), player.id, input) };
  });
}
