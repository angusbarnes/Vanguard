import { and, asc, eq, lte } from 'drizzle-orm';
import { worldSettingChanges, type DbExecutor, type Transaction } from '@vanguard/db';
import type { DefinitionRegistry } from '@vanguard/game-engine';
import {
  worldSettingsSchema,
  type UpdateWorldSettingsRequest,
  type WorldSettings,
} from '@vanguard/shared';
import type { GameContext } from '../context';
import { inTurn } from './queue';
import { publishToWorld } from '../realtime/publish';

/**
 * Settings of a world that an admin changes while the game runs (spec 22.5).
 * Read inside each command's transaction, like the clock, so a change takes
 * effect everywhere at once.
 */

export const defaultWorldSettings = ({ config }: DefinitionRegistry): WorldSettings => ({
  serverTariffPercent: config.serverTariffPercent,
  marketTaxPercent: config.marketTaxPercent,
  marketDrift: true,
});

export async function getWorldSettings(
  db: DbExecutor,
  definitions: DefinitionRegistry,
  worldId: string,
  /** As they were at this moment in real time; as they are now without one. */
  at?: Date,
): Promise<WorldSettings> {
  const changes = await db
    .select({ key: worldSettingChanges.key, value: worldSettingChanges.value })
    .from(worldSettingChanges)
    .where(
      and(eq(worldSettingChanges.worldId, worldId), at && lte(worldSettingChanges.createdAt, at)),
    )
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
  return inTurn(ctx, async (tx) => {
    await recordChanges(ctx, tx, worldId, adminId, changes, reason);
    await publishToWorld(tx, worldId, 'world.settings.changed', {});
    return getWorldSettings(tx, ctx.definitions, worldId);
  });
}

/** Writes down what an admin changed. Also for changes that are not settings, as a record only. */
export async function recordChanges(
  ctx: Pick<GameContext, 'wallClock'>,
  tx: Transaction,
  worldId: string,
  adminId: string,
  changes: object,
  reason: string,
): Promise<void> {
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
}
