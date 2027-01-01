import { purgeExpiredSessions } from '../authentication/sessions';
import type { ServerConfig } from '../config';
import type { GameContext } from '../context';
import { advanceMarket, purgeMarketHistory } from '../market/prices';
import { processDueEvents } from '../scheduler/processor';
import { findWorldByKey } from '../world/service';
import type { PeriodicTask, TaskLogger } from './periodic';
import { purgeFinishedWork } from './purge';

/** The worker's periodic tasks. */
export function createWorkerTasks(
  ctx: GameContext,
  config: Pick<ServerConfig, 'WORLD_KEY' | 'EVENT_POLL_INTERVAL_MS'>,
  log: TaskLogger,
): PeriodicTask[] {
  return [
    {
      name: 'process-scheduled-events',
      intervalMs: config.EVENT_POLL_INTERVAL_MS,
      runOnStart: true,
      run: async () => {
        const world = await findWorldByKey(ctx.db, config.WORLD_KEY);
        if (!world) return;
        const processed = await processDueEvents(ctx, world.id, {
          onError: (err, event, willRetry) =>
            log.error(
              { err, eventId: event.id, eventType: event.eventType, willRetry },
              'Scheduled event failed',
            ),
        });
        if (processed > 0) log.info({ processed }, 'Processed scheduled events');
      },
    },
    {
      // Not a scheduled event: one run catches up on any number of steps (spec 19.3).
      name: 'advance-market',
      intervalMs: 5_000,
      runOnStart: true,
      run: async () => {
        const world = await findWorldByKey(ctx.db, config.WORLD_KEY);
        if (!world) return;
        const steps = await advanceMarket(ctx, world);
        if (steps > 1) log.info({ steps }, 'Caught up on market prices');
      },
    },
    {
      name: 'purge-expired-sessions',
      intervalMs: 60 * 60 * 1000,
      runOnStart: true,
      run: async () => {
        const removed = await purgeExpiredSessions(ctx.db);
        if (removed > 0) log.info({ removed }, 'Purged expired sessions');
      },
    },
    {
      name: 'purge-finished-work',
      intervalMs: 60 * 60 * 1000,
      runOnStart: true,
      run: async () => {
        const removed = await purgeFinishedWork(ctx);
        if (removed.events + removed.jobs > 0) {
          log.info(removed, 'Purged processed events and finished jobs');
        }
        const prices = await purgeMarketHistory(ctx);
        if (prices > 0) log.info({ prices }, 'Purged old market prices');
      },
    },
  ];
}
