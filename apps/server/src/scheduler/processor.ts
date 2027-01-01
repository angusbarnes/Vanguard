import { and, asc, eq, isNull, lte, or } from 'drizzle-orm';
import {
  scheduledEvents,
  type DbExecutor,
  type ScheduledEventRow,
  type Transaction,
} from '@vanguard/db';
import { nextOccurrence } from '@vanguard/game-engine';
import { getGameTime, getGameTimeAtReal } from '../clock/service';
import type { GameContext } from '../context';
import { inTurn } from '../world/queue';
import { scheduleEvent, type NewScheduledEvent, type ScheduledEventType } from './events';
import { eventHandlers, type EventHandlers } from './handlers';

/**
 * Processes due scheduled events (spec 19.2).
 *
 * Each event runs in its own transaction, which claims the row, applies the
 * handler and marks it processed. A crash rolls all three back and the event
 * is simply picked up again; `SKIP LOCKED` keeps several workers apart.
 */

export const MAX_ATTEMPTS = 5;
const RETRY_BASE_MS = 5_000;

export interface ProcessorOptions {
  /** Upper bound per call, so shutdown is never kept waiting for long. */
  maxEvents?: number;
  handlers?: EventHandlers;
  onError?: (error: unknown, event: ScheduledEventRow, willRetry: boolean) => void;
}

/** Processes everything currently due, oldest first. Returns how many succeeded. */
export async function processDueEvents(
  ctx: GameContext,
  worldId: string,
  options: ProcessorOptions = {},
): Promise<number> {
  let processed = 0;
  for (let i = 0; i < (options.maxEvents ?? 500); i++) {
    const outcome = await processNextEvent(ctx, worldId, options);
    if (outcome === 'idle') break;
    if (outcome === 'processed') processed++;
  }
  return processed;
}

async function processNextEvent(
  ctx: GameContext,
  worldId: string,
  options: ProcessorOptions,
): Promise<'idle' | 'processed' | 'failed'> {
  const handlers = options.handlers ?? eventHandlers;
  let claimed: ScheduledEventRow | undefined;
  try {
    return await inTurn(ctx, async (tx) => {
      const due = await claimDueEvent(ctx, tx, worldId);
      if (!due) return 'idle';
      claimed = due.row;

      const type = claimed.eventType as ScheduledEventType;
      const handler = handlers[type];
      if (!handler) throw new Error(`No handler for event type "${type}"`);
      await handler.handle(ctx, tx, {
        worldId,
        entityId: claimed.entityId,
        dueGameTime: due.gameTime,
        dueRealTime: claimed.dueRealTime?.getTime() ?? null,
      });
      await tx
        .update(scheduledEvents)
        .set({ status: 'processed', processedAt: ctx.wallClock.now() })
        .where(eq(scheduledEvents.id, claimed.id));
      await scheduleRepeat(ctx, tx, claimed, handlers);
      return 'processed';
    });
  } catch (error) {
    if (!claimed) throw error; // The database itself failed, not an event.
    const willRetry = await recordFailure(ctx, claimed, error, handlers);
    options.onError?.(error, claimed, willRetry);
    return 'failed';
  }
}

/**
 * The earliest event that is due on either clock. A real-time one takes its
 * place among the game events by the game time of its moment, so that it makes
 * no difference how late the worker is.
 */
async function claimDueEvent(ctx: GameContext, tx: DbExecutor, worldId: string) {
  const realNow = ctx.wallClock.now();
  const gameNow = await getGameTime(ctx, tx, worldId);
  const claim = async (
    column: typeof scheduledEvents.dueGameTime | typeof scheduledEvents.dueRealTime,
    now: Date,
  ) => {
    const [event] = await tx
      .select()
      .from(scheduledEvents)
      .where(
        and(
          eq(scheduledEvents.worldId, worldId),
          eq(scheduledEvents.status, 'pending'),
          lte(column, now),
          or(isNull(scheduledEvents.retryAt), lte(scheduledEvents.retryAt, realNow)),
        ),
      )
      .orderBy(asc(column), asc(scheduledEvents.id))
      .limit(1)
      .for('update', { skipLocked: true });
    return event;
  };

  const game = await claim(scheduledEvents.dueGameTime, new Date(gameNow));
  const real = await claim(scheduledEvents.dueRealTime, realNow);
  if (real) {
    const gameTime = await getGameTimeAtReal(tx, worldId, real.dueRealTime!.getTime());
    if (!game || gameTime < game.dueGameTime!.getTime()) return { row: real, gameTime };
  }
  return game && { row: game, gameTime: game.dueGameTime!.getTime() };
}

async function scheduleRepeat(
  ctx: GameContext,
  tx: Transaction,
  event: ScheduledEventRow,
  handlers: EventHandlers,
) {
  const type = event.eventType as ScheduledEventType;
  const interval = handlers[type]?.repeatEvery?.(ctx);
  if (!interval) return;
  await scheduleEvent(tx, {
    worldId: event.worldId,
    type,
    entityType: event.entityType as NewScheduledEvent['entityType'],
    entityId: event.entityId,
    due: event.dueRealTime
      ? { realTime: nextOccurrence(event.dueRealTime.getTime(), interval) }
      : { gameTime: nextOccurrence(event.dueGameTime!.getTime(), interval) },
  });
}

/** Records a failed attempt. Retries back off; after MAX_ATTEMPTS the event is parked as failed. */
async function recordFailure(
  ctx: GameContext,
  event: ScheduledEventRow,
  error: unknown,
  handlers: EventHandlers,
): Promise<boolean> {
  const attempts = event.attempts + 1;
  const willRetry = attempts < MAX_ATTEMPTS;
  await inTurn(ctx, async (tx) => {
    await tx
      .update(scheduledEvents)
      .set({
        attempts,
        status: willRetry ? 'pending' : 'failed',
        lastError: String(error instanceof Error ? (error.stack ?? error.message) : error),
        retryAt: new Date(ctx.wallClock.now().getTime() + RETRY_BASE_MS * 2 ** (attempts - 1)),
      })
      .where(and(eq(scheduledEvents.id, event.id), eq(scheduledEvents.status, 'pending')));
    // One bad occurrence must not end a repeating event for good.
    if (!willRetry) await scheduleRepeat(ctx, tx, event, handlers);
  });
  return willRetry;
}
