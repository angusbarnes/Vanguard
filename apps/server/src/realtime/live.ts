import type { DbExecutor, Transaction } from '@vanguard/db';
import type { ServerToClientEvents } from '@vanguard/shared';
import type { GameContext } from '../context';

/**
 * Live events on their way to players (spec 21).
 *
 * What a transaction publishes waits until it has committed, so clients only
 * ever hear about what has really happened. Then it goes straight to whoever
 * listens, which is Socket.IO in the same process.
 */

export interface RealtimeMessage<
  E extends keyof ServerToClientEvents = keyof ServerToClientEvents,
> {
  room: string;
  event: E;
  payload: Parameters<ServerToClientEvents[E]>[0];
}

type Listener = (message: RealtimeMessage) => void;

export class LiveChannel {
  private readonly listeners = new Set<Listener>();

  /** Returns a function that ends it. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  send(messages: readonly RealtimeMessage[]): void {
    for (const message of messages) for (const listener of this.listeners) listener(message);
  }
}

/** What each open transaction has published so far. */
const waiting = new WeakMap<DbExecutor, RealtimeMessage[]>();

/** Keeps a message until the transaction commits. */
export function announce(tx: DbExecutor, message: RealtimeMessage): void {
  const messages = waiting.get(tx);
  if (!messages) {
    throw new Error(`"${message.event}" was published outside \`transact\`: nobody would hear it`);
  }
  messages.push(message);
}

/**
 * Runs a database transaction that may publish live events. They are sent once
 * it has committed, and dropped if it fails.
 *
 * For what belongs to a player alone, such as preferences. Everything that
 * changes the world must take its turn: see `inTurn` in `world/queue.ts`.
 */
export async function transact<T>(
  ctx: Pick<GameContext, 'db' | 'live'>,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const messages: RealtimeMessage[] = [];
  const result = await ctx.db.transaction((tx) => {
    waiting.set(tx, messages);
    return work(tx);
  });
  ctx.live.send(messages);
  return result;
}
