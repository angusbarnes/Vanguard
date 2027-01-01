import { eq, sql } from 'drizzle-orm';
import { playerSettings } from '@vanguard/db';
import { DEFAULT_PINNED_RESOURCES, preferencesSchema, type Preferences } from '@vanguard/shared';
import { AppError } from '../api/errors';
import type { GameContext } from '../context';
import { transact } from '../realtime/live';
import { publishToPlayer } from '../realtime/publish';

/**
 * Preferences (spec 20.1). They belong to the account, not to the browser, so
 * that every device shows the same.
 */

const DEFAULTS: Preferences = { pinnedResources: [...DEFAULT_PINNED_RESOURCES] };

const isPinnable = ({ definitions }: GameContext, id: string) =>
  definitions.resources.has(id) || definitions.items.has(id);

export async function getPreferences(ctx: GameContext, playerId: string): Promise<Preferences> {
  const [row] = await ctx.db
    .select({ preferences: playerSettings.preferences })
    .from(playerSettings)
    .where(eq(playerSettings.playerId, playerId));
  const saved = preferencesSchema.safeParse(row?.preferences);
  if (!saved.success) return DEFAULTS;
  // A resource may have been removed from the game since.
  return { pinnedResources: saved.data.pinnedResources.filter((id) => isPinnable(ctx, id)) };
}

/** The last change wins. */
export async function savePreferences(
  ctx: GameContext,
  playerId: string,
  preferences: Preferences,
): Promise<Preferences> {
  const unknown = preferences.pinnedResources.find((id) => !isPinnable(ctx, id));
  if (unknown) throw new AppError(400, 'UNKNOWN_RESOURCE', `"${unknown}" cannot be pinned.`);
  return transact(ctx, async (tx) => {
    await tx
      .update(playerSettings)
      .set({
        preferences: sql`${playerSettings.preferences} || ${JSON.stringify(preferences)}::jsonb`,
      })
      .where(eq(playerSettings.playerId, playerId));
    await publishToPlayer(tx, playerId, 'player.preferences.changed', preferences);
    return preferences;
  });
}
