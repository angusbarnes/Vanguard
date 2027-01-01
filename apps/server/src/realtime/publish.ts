import { sql } from 'drizzle-orm';
import type { DbExecutor } from '@vanguard/db';
import { socketRooms, type ServerToClientEvents } from '@vanguard/shared';

/**
 * Publishing real-time events (spec 21).
 *
 * Events travel through Postgres NOTIFY rather than directly to Socket.IO:
 * - the worker is a separate process with no sockets, and uses the same path;
 * - NOTIFY is transactional, so clients only ever hear about committed changes.
 *
 * API processes listen on the channel and relay each message to its room.
 */
export const REALTIME_CHANNEL = 'vanguard_realtime';

/** Postgres rejects NOTIFY payloads of 8000 bytes or more. */
const MAX_PAYLOAD_BYTES = 7900;

export interface RealtimeMessage<
  E extends keyof ServerToClientEvents = keyof ServerToClientEvents,
> {
  room: string;
  event: E;
  payload: Parameters<ServerToClientEvents[E]>[0];
}

async function publish<E extends keyof ServerToClientEvents>(
  db: DbExecutor,
  message: RealtimeMessage<E>,
): Promise<void> {
  const json = JSON.stringify(message);
  if (Buffer.byteLength(json) > MAX_PAYLOAD_BYTES) {
    throw new Error(`Real-time event ${message.event} is too large to publish`);
  }
  await db.execute(sql`select pg_notify(${REALTIME_CHANNEL}, ${json})`);
}

export const publishToWorld = <E extends keyof ServerToClientEvents>(
  db: DbExecutor,
  worldId: string,
  event: E,
  payload: RealtimeMessage<E>['payload'],
) => publish(db, { room: socketRooms.world(worldId), event, payload });

export const publishToPlayer = <E extends keyof ServerToClientEvents>(
  db: DbExecutor,
  playerId: string,
  event: E,
  payload: RealtimeMessage<E>['payload'],
) => publish(db, { room: socketRooms.player(playerId), event, payload });

/** More ids than this would not fit in one message. */
const IDS_PER_MESSAGE = 150;

/** Tells a player to reload what is in some of their buildings. */
export async function publishStocks(
  db: DbExecutor,
  playerId: string,
  buildingIds: readonly string[],
): Promise<void> {
  for (let i = 0; i < buildingIds.length; i += IDS_PER_MESSAGE) {
    await publishToPlayer(db, playerId, 'player.stocks.changed', {
      buildingIds: buildingIds.slice(i, i + IDS_PER_MESSAGE),
    });
  }
}
