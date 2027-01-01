import { remember } from './memory';
import { eq } from 'drizzle-orm';
import { gameClockPoints, gameClocks, worlds, type Transaction } from '@vanguard/db';
import { DAY_MS, gameTimeAt, nextOccurrence, type DefinitionRegistry } from '@vanguard/game-engine';
import { createSystemAccounts } from '../assets/accounts';
import { syncAssetDefinitions } from '../assets/definitions';
import type { ServerConfig } from '../config';
import type { GameContext } from '../context';
import { inTurn } from './queue';
import { toEngineClock } from '../clock/service';
import { collectionInterval } from '../scheduler/handlers';
import { findWorldByKey } from './service';

/**
 * Creates what a world needs besides its map: a running clock and the SYSTEM
 * accounts. Also sets when what repeats is due first. Existing state is
 * left alone, so this is safe to repeat.
 */
export async function initialiseWorldState(
  tx: Transaction,
  registry: DefinitionRegistry,
  options: { worldId: string; realNow: Date; gameSpeed: number },
): Promise<void> {
  const { worldId, realNow } = options;
  // Game time starts out equal to real time, which keeps it readable.
  const [started] = await remember(
    tx,
    gameClocks,
    tx
      .insert(gameClocks)
      .values({
        worldId,
        anchorRealTime: realNow,
        anchorGameTime: realNow,
        speedMultiplier: options.gameSpeed,
        updatedAt: realNow,
      })
      .onConflictDoNothing()
      .returning(),
  );
  if (started) {
    await remember(
      tx,
      gameClockPoints,
      tx
        .insert(gameClockPoints)
        .values({ worldId, realTime: realNow, gameTime: realNow })
        .returning(),
    );
  }
  await createSystemAccounts(tx, worldId);

  // Not from memory: a world that is being imported is in no server yet.
  const [clock] = await tx.select().from(gameClocks).where(eq(gameClocks.worldId, worldId));
  if (!clock) throw new Error(`World ${worldId} has no game clock`);
  const gameNow = gameTimeAt(toEngineClock(clock), realNow.getTime());
  const [world] = await tx.select().from(worlds).where(eq(worlds.id, worldId));
  if (world?.nextCollectionAt && world.nextTariffAt) return;
  const collection = collectionInterval(registry);
  await remember(
    tx,
    worlds,
    tx
      .update(worlds)
      .set({
        nextCollectionAt: world?.nextCollectionAt ?? new Date(nextOccurrence(gameNow, collection)),
        // At midnight UTC, whatever the speed of the game (spec 5.6).
        nextTariffAt: world?.nextTariffAt ?? new Date(nextOccurrence(realNow.getTime(), DAY_MS)),
      })
      .where(eq(worlds.id, worldId))
      .returning(),
  );
}

/**
 * Start-up step of every server process: syncs static definitions into the
 * database and completes the state of a world imported by an older version.
 */
export async function prepareGameData(ctx: GameContext, config: ServerConfig): Promise<void> {
  await syncAssetDefinitions(ctx.db, ctx.definitions);
  const world = await findWorldByKey(ctx.db, config.WORLD_KEY);
  if (!world) return;
  await inTurn(ctx, (tx) =>
    initialiseWorldState(tx, ctx.definitions, {
      worldId: world.id,
      realNow: ctx.wallClock.now(),
      gameSpeed: config.INITIAL_GAME_SPEED,
    }),
  );
}
