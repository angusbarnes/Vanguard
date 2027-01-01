import { purgeExpiredSessions } from '../authentication/sessions';
import type { ServerConfig } from '../config';
import type { GameContext } from '../context';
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
      },
    },
  ];
}
