import { AsyncLocalStorage } from 'node:async_hooks';
import type { Transaction } from '@vanguard/db';
import { AppError } from '../api/errors';
import type { GameContext } from '../context';
import { transact } from '../realtime/live';

/**
 * Everything that changes the world waits here and runs one at a time, in the
 * order it came (spec 4.3): players' commands, due events, market prices, and
 * who is present. So nothing that changes the world can interleave.
 */
export class WorldQueue {
  private last: Promise<unknown> = Promise.resolve();
  private readonly running = new AsyncLocalStorage<true>();
  private closedBecause: string | null = null;

  run<T>(turn: () => Promise<T>): Promise<T> {
    // It would wait for itself, for ever.
    if (this.running.getStore()) {
      return Promise.reject(new Error('A turn in the world cannot wait for another turn'));
    }
    const result = this.last.then(() => {
      if (this.closedBecause) throw new AppError(503, 'WORLD_NOT_AVAILABLE', this.closedBecause);
      return this.running.run(true, turn);
    });
    this.last = result.catch(() => undefined);
    return result;
  }

  /** Refuses every turn that has not begun, until it is opened again. */
  close(reason: string): void {
    this.closedBecause = reason;
  }

  open(): void {
    this.closedBecause = null;
  }
}

/**
 * Runs a transaction that changes the world, when it is its turn. This does not
 * bring armies and battles up to date first: commands use `runInWorld`.
 */
export const inTurn = <T>(
  ctx: Pick<GameContext, 'db' | 'live' | 'queue'>,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> => ctx.queue.run(() => transact(ctx, work));
