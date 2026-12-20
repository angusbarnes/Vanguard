import type { Database } from '@vanguard/db';
import { purgeExpiredSessions } from '../authentication/sessions';
import type { PeriodicTask, TaskLogger } from './periodic';

/** The worker's periodic tasks. Game tasks (collection, proximity...) are added in later milestones. */
export function createWorkerTasks(db: Database, log: TaskLogger): PeriodicTask[] {
  return [
    {
      name: 'purge-expired-sessions',
      intervalMs: 60 * 60 * 1000,
      runOnStart: true,
      run: async () => {
        const removed = await purgeExpiredSessions(db);
        if (removed > 0) log.info({ removed }, 'Purged expired sessions');
      },
    },
  ];
}
