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

/** Something on the map is different, new or gone. Who is told, and what, is decided by `visibility/feed.ts`. */
export interface WorldChange {
  worldId: string;
  kind: 'building' | 'army' | 'convoy' | 'battle';
  id: string;
  /** Null for a battle. */
  ownerId: string | null;
}

type Listener = (message: RealtimeMessage) => void;
type ChangeListener = (changes: readonly WorldChange[]) => Promise<void>;

export class LiveChannel {
  private readonly changeListeners = new Set<ChangeListener>();
  private readonly listeners = new Set<Listener>();

  /** Returns a function that ends it. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Called inside the turn, which waits for it. It must not throw. */
  onChanges(listener: ChangeListener): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  async sendChanges(changes: readonly WorldChange[]): Promise<void> {
    if (changes.length === 0) return;
    for (const listener of this.changeListeners) await listener(changes);
  }

  send(messages: readonly RealtimeMessage[]): void {
    for (const message of messages) for (const listener of this.listeners) listener(message);
  }
}

/** What each open transaction has published so far. */
export interface Outbox {
  messages: RealtimeMessage[];
  changes: WorldChange[];
}
const waiting = new WeakMap<DbExecutor, Outbox>();

function outboxOf(tx: DbExecutor, what: string): Outbox {
  const outbox = waiting.get(tx);
  if (!outbox)
    throw new Error(`"${what}" was published outside \`transact\`: nobody would hear it`);
  return outbox;
}

/** Keeps a message until the transaction commits. */
export function announce(tx: DbExecutor, message: RealtimeMessage): void {
  outboxOf(tx, message.event).messages.push(message);
}

/** Tells whoever can see it that something on the map has changed, once the transaction commits. */
export function announceChange(tx: DbExecutor, change: WorldChange): void {
  const { changes } = outboxOf(tx, change.kind);
  if (!changes.some((c) => c.id === change.id)) changes.push(change);
}

/** Runs something with `tx`, and returns what it has published, for the caller to send. */
export async function collectIn<T>(
  tx: Transaction,
  work: (tx: Transaction) => Promise<T>,
): Promise<Outbox & { result: T }> {
  const outbox: Outbox = { messages: [], changes: [] };
  waiting.set(tx, outbox);
  return { ...outbox, result: await work(tx) };
}

/** The same in a transaction of its own. */
export const collect = <T>(
  ctx: Pick<GameContext, 'db'>,
  work: (tx: Transaction) => Promise<T>,
): Promise<Outbox & { result: T }> => ctx.db.transaction((tx) => collectIn(tx, work));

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
  const { result, messages } = await collect(ctx, work);
  ctx.live.send(messages);
  return result;
}
