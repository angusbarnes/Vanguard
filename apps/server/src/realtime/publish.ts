import type { DbExecutor } from '@vanguard/db';
import { socketRooms, type ServerToClientEvents } from '@vanguard/shared';
import { announce, type RealtimeMessage } from './live';

/**
 * Publishing live events (spec 21). They wait for the transaction that
 * publishes them to commit: see `live.ts`.
 */

export const publishToWorld = async <E extends keyof ServerToClientEvents>(
  tx: DbExecutor,
  worldId: string,
  event: E,
  payload: RealtimeMessage<E>['payload'],
) => announce(tx, { room: socketRooms.world(worldId), event, payload });

export const publishToPlayer = async <E extends keyof ServerToClientEvents>(
  tx: DbExecutor,
  playerId: string,
  event: E,
  payload: RealtimeMessage<E>['payload'],
) => announce(tx, { room: socketRooms.player(playerId), event, payload });

/** Tells a player to reload what is in some of their buildings. */
export const publishStocks = (tx: DbExecutor, playerId: string, buildingIds: readonly string[]) =>
  publishToPlayer(tx, playerId, 'player.stocks.changed', { buildingIds: [...buildingIds] });
