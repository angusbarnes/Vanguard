import type { FastifyInstance } from 'fastify';
import { preferencesSchema, type Preferences } from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getPreferences, savePreferences } from './service';

/** The player's own preferences (spec 20.1). */
export async function preferenceRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/api/preferences', async (request): Promise<Preferences> => {
    const { player } = requireAuth(request);
    return getPreferences(ctx, player.id);
  });

  app.put('/api/preferences', async (request): Promise<Preferences> => {
    const { player } = requireAuth(request);
    return savePreferences(ctx, player.id, parseInput(preferencesSchema, request.body));
  });
}
