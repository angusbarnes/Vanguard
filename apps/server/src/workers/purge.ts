import { and, inArray, lt, ne } from 'drizzle-orm';
import { productionJobs, type DbExecutor } from '@vanguard/db';
import { DAY_MS } from '@vanguard/game-engine';
import type { GameContext } from '../context';

/**
 * Throws away production jobs that are finished or lost (spec 19.3). Nothing
 * reads them again. Returns how many there were.
 */

/** Real days that a finished row is kept, for looking into problems. */
export const KEEP_FINISHED_DAYS = 3;
/** Rows deleted per statement, so that no delete holds its locks for long. */
const BATCH_SIZE = 5_000;

export async function purgeFinishedWork(
  ctx: Pick<GameContext, 'db' | 'wallClock'>,
  batchSize = BATCH_SIZE,
): Promise<number> {
  const before = new Date(ctx.wallClock.now().getTime() - KEEP_FINISHED_DAYS * DAY_MS);
  return inBatches(() => purgeJobs(ctx.db, before, batchSize), batchSize);
}

async function inBatches(deleteBatch: () => Promise<number>, batchSize: number): Promise<number> {
  let total = 0;
  for (;;) {
    const removed = await deleteBatch();
    total += removed;
    if (removed < batchSize) return total;
  }
}

/**
 * A job has no real time of finishing, so its age counts from when it was
 * started. Whatever is still in progress stays, however old.
 */
async function purgeJobs(db: DbExecutor, before: Date, limit: number): Promise<number> {
  const old = db
    .select({ id: productionJobs.id })
    .from(productionJobs)
    .where(and(ne(productionJobs.status, 'in_progress'), lt(productionJobs.createdAt, before)))
    .limit(limit);
  const removed = await db
    .delete(productionJobs)
    .where(inArray(productionJobs.id, old))
    .returning({ id: productionJobs.id });
  return removed.length;
}
