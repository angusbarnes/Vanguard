import { purgeExpiredSessions } from '../authentication/sessions';
import type { ServerConfig } from '../config';
import type { GameContext } from '../context';
import { advanceMarket, purgeMarketHistory } from '../market/prices';
import { isCatchingUp, processDueTimers } from '../scheduler/processor';
import { saveWorld } from '../world/queue';
import { findWorldByKey } from '../world/service';
import type { PeriodicTask, TaskLogger } from './periodic';
import { purgeFinishedWork, purgeMovements } from './purge';

/** The worker's periodic tasks. */
export function createWorkerTasks(
  ctx: GameContext,
  config: Pick<ServerConfig, 'WORLD_KEY' | 'EVENT_POLL_INTERVAL_MS' | 'SAVE_INTERVAL_MS'>,
  log: TaskLogger,
): PeriodicTask[] {
  return [
    {
      name: 'process-timers',
      intervalMs: config.EVENT_POLL_INTERVAL_MS,
      runOnStart: true,
      run: async () => {
        const world = await findWorldByKey(ctx.db, config.WORLD_KEY);
        if (!world) return;
        const processed = await processDueTimers(ctx, world.id);
        if (processed > 0) log.info({ processed }, 'Processed timers');
      },
    },
    {
      // Not a timer of the world: one run catches up on any number of steps (spec 19.3).
      name: 'advance-market',
      intervalMs: 5_000,
      runOnStart: true,
      run: async () => {
        const world = await findWorldByKey(ctx.db, config.WORLD_KEY);
        if (!world) return;
        try {
          const steps = await advanceMarket(ctx, world);
          if (steps > 1) log.info({ steps }, 'Caught up on market prices');
        } catch (error) {
          if (!isCatchingUp(error)) throw error; // Otherwise it has its turn after that.
        }
      },
    },
    ...(config.SAVE_INTERVAL_MS > 0
      ? [
          {
            name: 'save-world',
            intervalMs: config.SAVE_INTERVAL_MS,
            run: () => saveWorld(ctx),
          },
        ]
      : []),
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
        if (removed > 0) log.info({ removed }, 'Purged finished jobs');
        const movements = await purgeMovements(ctx);
        if (movements > 0) log.info({ movements }, 'Purged old movements of goods');
        const prices = await purgeMarketHistory(ctx);
        if (prices > 0) log.info({ prices }, 'Purged old market prices');
      },
    },
  ];
}
