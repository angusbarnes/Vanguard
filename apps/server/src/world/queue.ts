import { AsyncLocalStorage } from 'node:async_hooks';
import type { Transaction } from '@vanguard/db';
import { AppError } from '../api/errors';
import type { GameContext } from '../context';
import { collect } from '../realtime/live';
import { attachMemory } from './memory';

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

  /** Whether whoever asks is part of the turn that is running. */
  isMyTurn(): boolean {
    return this.running.getStore() === true;
  }

  /** Refuses every turn that has not begun, until it is opened again. */
  close(reason: string): void {
    this.closedBecause = reason;
  }

  open(): void {
    this.closedBecause = null;
  }
}

type Turn = Pick<GameContext, 'db' | 'live' | 'queue' | 'memory'>;

/**
 * Runs a transaction that changes the world, when it is its turn. This does not
 * bring armies and battles up to date first: commands use `runInWorld`.
 */
export const inTurn = <T>(ctx: Turn, work: (tx: Transaction) => Promise<T>): Promise<T> =>
  ctx.queue.run(() => changeWorld(ctx, work));

/**
 * Reads the world when nobody is changing it, so that what is seen has really
 * happened. Whatever shows the world to players goes through this. It takes its
 * turn like a command, so a command cannot use it.
 */
export const readWorld = <T>(ctx: Turn, read: () => Promise<T>): Promise<T> =>
  ctx.queue.run(async () => {
    await ctx.memory.load(ctx.db);
    return read();
  });

/**
 * One transaction that changes the world, in the database and in memory. Only
 * inside a turn: it is for turns that need more than one (see `runInWorld`).
 *
 * A refusal leaves both as they were. After any other failure nobody knows what
 * the database has, not even whether it committed, so the next turn loads the
 * world again.
 */
export async function changeWorld<T>(ctx: Turn, work: (tx: Transaction) => Promise<T>): Promise<T> {
  const { memory } = ctx;
  await memory.load(ctx.db);
  memory.begin();
  let finished = false;
  let outcome;
  try {
    outcome = await collect(ctx, async (tx) => {
      attachMemory(tx, () => memory);
      const value = await work(tx);
      await memory.save(tx);
      finished = true;
      return value;
    });
  } catch (error) {
    if (!finished && error instanceof AppError) memory.undo();
    else memory.forget();
    throw error;
  }
  memory.settle();
  ctx.live.send(outcome.messages);
  await ctx.live.sendChanges(outcome.changes);
  return outcome.result;
}
