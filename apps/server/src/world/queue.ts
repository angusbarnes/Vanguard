import { AsyncLocalStorage } from 'node:async_hooks';
import type { Transaction } from '@vanguard/db';
import type { ServerToClientEvents } from '@vanguard/shared';
import { AppError } from '../api/errors';
import type { GameContext } from '../context';
import { collect, collectIn, type Outbox } from '../realtime/live';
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

type Turn = Pick<GameContext, 'db' | 'live' | 'queue' | 'memory' | 'savesLater'>;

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
  await tell(ctx, outcome);
  return outcome.result;
}

async function tell({ live }: Turn, { messages, changes }: Outbox): Promise<void> {
  live.send(messages);
  await live.sendChanges(changes);
}

/** Tells players only to look again. They would not notice that it happened twice. */
const MINOR: ReadonlySet<string> = new Set([
  'player.assets.changed',
  'player.bank.changed',
  'player.building.changed',
  'player.stocks.changed',
] satisfies (keyof ServerToClientEvents)[]);

/**
 * A change that the world makes by itself all the time, and would make again in
 * the same way. It happens in memory alone, and is saved with the next command
 * or by `saveWorld`, whichever comes first (spec 4.4). Until then a crash takes
 * it back, and it is due again.
 *
 * What players are told must not be taken back, so then it is saved at once. If
 * it needs the database after all, it starts again with a transaction.
 */
export async function runRoutine(
  ctx: Turn,
  work: (tx: Transaction) => Promise<void>,
): Promise<void> {
  if (!ctx.savesLater) return changeWorld(ctx, work);
  const { memory } = ctx;
  await memory.load(ctx.db);
  memory.begin();
  let asked = false;
  const tx = withoutDatabase(() => (asked = true));
  attachMemory(tx, () => memory);
  let outbox: Outbox;
  try {
    outbox = await collectIn(tx, work);
    if (asked) throw new Error('It went on without what it asked the database for');
  } catch (error) {
    // The database knows nothing of it, so there is no doubt about how it was before.
    memory.undo();
    if (asked) return changeWorld(ctx, work);
    throw error;
  }
  if (outbox.changes.length > 0 || outbox.messages.some((m) => !MINOR.has(m.event))) {
    await save(ctx);
  }
  memory.settle();
  await tell(ctx, outbox);
}

/** Stands in for a transaction. Whoever wants to use it as one gets an error. */
const withoutDatabase = (onUse: () => void): Transaction =>
  new Proxy({} as Transaction, {
    get: () => {
      onUse();
      throw new Error('This change was to do without the database');
    },
  });

/** Saves what has happened in memory alone. The server does this every few seconds, and when it stops. */
export const saveWorld = (ctx: Turn): Promise<void> => ctx.queue.run(() => saveNow(ctx));

/** The same within a turn, but not within a transaction. */
export async function saveNow(ctx: Turn): Promise<void> {
  if (!ctx.memory.hasUnsaved) return;
  ctx.memory.begin();
  await save(ctx);
  ctx.memory.settle();
}

/** Everything that the database lacks, in one transaction. So it always has a moment that really was. */
async function save({ db, memory }: Turn): Promise<void> {
  try {
    await db.transaction((tx) => memory.save(tx));
  } catch (error) {
    memory.forget();
    throw error;
  }
}
