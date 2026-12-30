import { and, eq } from 'drizzle-orm';
import { playerAbsences, players, type DbExecutor, type Transaction } from '@vanguard/db';
import { HOUR_MS } from '@vanguard/game-engine';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { scheduleEvent } from '../scheduler/events';

/**
 * Who is playing (spec 8.3). A player is present while a browser is connected,
 * and automatic collection stops some time after the last one is gone.
 *
 * Absence is stored as the moment in game time at which it began. A "last seen"
 * that is refreshed now and then would not do: when the game runs fast, whole
 * game days pass between two refreshes.
 */

export async function setPresence(
  ctx: GameContext,
  worldId: string,
  playerId: string,
  present: boolean,
): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    if (!present) return beginAbsence(ctx, tx, worldId, [playerId]);
    await tx
      .delete(playerAbsences)
      .where(and(eq(playerAbsences.worldId, worldId), eq(playerAbsences.playerId, playerId)));
  });
}

/** When the API server starts: it may have stopped without noticing that players left. */
export async function markEveryoneAbsent(ctx: GameContext, worldId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const everyone = await tx.select({ id: players.id }).from(players);
    await beginAbsence(
      ctx,
      tx,
      worldId,
      everyone.map((p) => p.id),
    );
  });
}

/** Those who are away already stay so since the same moment. */
async function beginAbsence(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  playerIds: readonly string[],
): Promise<void> {
  if (playerIds.length === 0) return;
  const now = await getGameTime(ctx, tx, worldId);
  const left = await tx
    .insert(playerAbsences)
    .values(playerIds.map((playerId) => ({ worldId, playerId, since: new Date(now) })))
    .onConflictDoNothing()
    .returning({ playerId: playerAbsences.playerId });
  for (const { playerId } of left) {
    await scheduleEvent(tx, {
      worldId,
      type: 'OFFLINE_COLLECTION',
      entityType: 'player',
      entityId: playerId,
      dueGameTime: now + ctx.definitions.config.offlineCollectionHours * HOUR_MS,
    });
  }
}

/** Since when players have been away (game time, ms), by player id. Those present are missing. */
export async function loadAbsences(db: DbExecutor, worldId: string): Promise<Map<string, number>> {
  const rows = await db.select().from(playerAbsences).where(eq(playerAbsences.worldId, worldId));
  return new Map(rows.map((r) => [r.playerId, r.since.getTime()]));
}
