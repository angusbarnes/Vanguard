import { and, eq } from 'drizzle-orm';
import { gameClockPoints, gameClocks, scheduledEvents, type Transaction } from '@vanguard/db';
import { MINUTE_MS, nextOccurrence, type DefinitionRegistry } from '@vanguard/game-engine';
import { createSystemAccounts } from '../assets/accounts';
import { syncAssetDefinitions } from '../assets/definitions';
import type { ServerConfig } from '../config';
import type { GameContext } from '../context';
import { resumeMilitary } from '../battles/military';
import { getGameTime } from '../clock/service';
import { scheduleEvent } from '../scheduler/events';
import { findWorldByKey } from './service';

/**
 * Creates what a world needs besides its map: a running clock and the SYSTEM
 * accounts. Also starts the repeating auto-collection event. Existing state is
 * left alone, so this is safe to repeat.
 */
export async function initialiseWorldState(
  tx: Transaction,
  registry: DefinitionRegistry,
  options: { worldId: string; realNow: Date; gameSpeed: number },
): Promise<void> {
  const { worldId, realNow } = options;
  // Game time starts out equal to real time, which keeps it readable.
  const [started] = await tx
    .insert(gameClocks)
    .values({
      worldId,
      anchorRealTime: realNow,
      anchorGameTime: realNow,
      speedMultiplier: options.gameSpeed,
      updatedAt: realNow,
    })
    .onConflictDoNothing()
    .returning({ worldId: gameClocks.worldId });
  if (started) {
    await tx.insert(gameClockPoints).values({ worldId, realTime: realNow, gameTime: realNow });
  }
  await createSystemAccounts(tx, worldId);

  const [pending] = await tx
    .select({ id: scheduledEvents.id })
    .from(scheduledEvents)
    .where(
      and(
        eq(scheduledEvents.worldId, worldId),
        eq(scheduledEvents.eventType, 'AUTO_COLLECTION'),
        eq(scheduledEvents.status, 'pending'),
      ),
    )
    .limit(1);
  if (!pending) {
    const gameNow = await getGameTime({ wallClock: { now: () => realNow } }, tx, worldId);
    await scheduleEvent(tx, {
      worldId,
      type: 'AUTO_COLLECTION',
      entityType: 'world',
      entityId: worldId,
      due: {
        gameTime: nextOccurrence(
          gameNow,
          registry.config.autoCollectionIntervalMinutes * MINUTE_MS,
        ),
      },
    });
  }
}

/**
 * Start-up step of every server process: syncs static definitions into the
 * database and completes the state of a world imported by an older version.
 */
export async function prepareGameData(ctx: GameContext, config: ServerConfig): Promise<void> {
  await syncAssetDefinitions(ctx.db, ctx.definitions);
  const world = await findWorldByKey(ctx.db, config.WORLD_KEY);
  if (!world) return;
  await ctx.db.transaction((tx) =>
    initialiseWorldState(tx, ctx.definitions, {
      worldId: world.id,
      realNow: ctx.wallClock.now(),
      gameSpeed: config.INITIAL_GAME_SPEED,
    }),
  );
  await ctx.db.transaction((tx) => resumeMilitary(ctx, tx, world.id));
}
