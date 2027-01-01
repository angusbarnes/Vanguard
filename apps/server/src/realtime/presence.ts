import { and, eq } from 'drizzle-orm';
import { playerAbsences, players, type DbExecutor, type Transaction } from '@vanguard/db';
import { HOUR_MS } from '@vanguard/game-engine';
import { absenceKey, memoryOf, remember } from '../world/memory';
import type { GameContext } from '../context';
import { inTurn } from '../world/queue';
import { scheduleEvent } from '../scheduler/events';

/**
 * Who is playing (spec 8.3). A player is present while a browser is connected,
 * and automatic collection stops some time after the last one is gone.
 *
 * Absence is stored as the real time at which it began, and the limit is real
 * hours: how fast the world runs has nothing to do with how long somebody has
 * been away (spec 5.6).
 */

export async function setPresence(
  ctx: GameContext,
  worldId: string,
  playerId: string,
  present: boolean,
): Promise<void> {
  await inTurn(ctx, async (tx) => {
    if (!present) return beginAbsence(ctx, tx, worldId, [playerId]);
    await tx
      .delete(playerAbsences)
      .where(and(eq(playerAbsences.worldId, worldId), eq(playerAbsences.playerId, playerId)));
    memoryOf(tx).absences.remove(absenceKey(worldId, playerId));
  });
}

/** When the API server starts: it may have stopped without noticing that players left. */
export async function markEveryoneAbsent(ctx: GameContext, worldId: string): Promise<void> {
  await inTurn(ctx, async (tx) => {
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
  const now = ctx.wallClock.now().getTime();
  const left = await remember(
    tx,
    playerAbsences,
    tx
      .insert(playerAbsences)
      .values(playerIds.map((playerId) => ({ worldId, playerId, since: new Date(now) })))
      .onConflictDoNothing()
      .returning(),
  );
  for (const { playerId } of left) {
    await scheduleEvent(tx, {
      worldId,
      type: 'OFFLINE_COLLECTION',
      entityType: 'player',
      entityId: playerId,
      due: { realTime: now + ctx.definitions.config.offlineCollectionHours * HOUR_MS },
    });
  }
}

/** Since when players have been away (real time, ms), by player id. Those present are missing. */
export async function loadAbsences(db: DbExecutor, worldId: string): Promise<Map<string, number>> {
  const rows = memoryOf(db).absences.by('world', worldId);
  return new Map(rows.map((r) => [r.playerId, r.since.getTime()]));
}
