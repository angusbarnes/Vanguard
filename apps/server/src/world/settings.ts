import { asc, eq } from 'drizzle-orm';
import { worldSettingChanges, type DbExecutor } from '@vanguard/db';
import type { DefinitionRegistry } from '@vanguard/game-engine';
import {
  worldSettingsSchema,
  type UpdateWorldSettingsRequest,
  type WorldSettings,
} from '@vanguard/shared';
import type { GameContext } from '../context';

/**
 * Settings of a world that an admin changes while the game runs (spec 22.5).
 * Read inside each command's transaction, like the clock, so a change takes
 * effect everywhere at once.
 */

export const defaultWorldSettings = ({ config }: DefinitionRegistry): WorldSettings => ({
  serverTariffPercent: config.serverTariffPercent,
  marketSpread: config.market.spread,
});

export async function getWorldSettings(
  db: DbExecutor,
  definitions: DefinitionRegistry,
  worldId: string,
): Promise<WorldSettings> {
  const changes = await db
    .select({ key: worldSettingChanges.key, value: worldSettingChanges.value })
    .from(worldSettingChanges)
    .where(eq(worldSettingChanges.worldId, worldId))
    .orderBy(asc(worldSettingChanges.id));
  const settings: Record<string, unknown> = { ...defaultWorldSettings(definitions) };
  const { shape } = worldSettingsSchema;
  for (const { key, value } of changes) {
    // A setting that has since been dropped, or whose limits have narrowed, is ignored.
    const schema = Object.hasOwn(shape, key) ? shape[key as keyof WorldSettings] : undefined;
    if (schema?.safeParse(value).success) settings[key] = value;
  }
  return worldSettingsSchema.parse(settings);
}

export async function updateWorldSettings(
  ctx: GameContext,
  worldId: string,
  adminId: string,
  { changes, reason }: UpdateWorldSettingsRequest,
): Promise<WorldSettings> {
  return ctx.db.transaction(async (tx) => {
    await tx.insert(worldSettingChanges).values(
      Object.entries(changes).map(([key, value]) => ({
        worldId,
        key,
        value,
        changedBy: adminId,
        reason,
        createdAt: ctx.wallClock.now(),
      })),
    );
    return getWorldSettings(tx, ctx.definitions, worldId);
  });
}
