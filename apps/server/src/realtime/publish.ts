import type { DbExecutor } from '@vanguard/db';
import { socketRooms, type ServerToClientEvents } from '@vanguard/shared';
import { announce, announceChange, type RealtimeMessage, type WorldChange } from './live';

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

/** Something on the map is different, new or gone: those who can see it are told (spec 21.1). */
export const publishChange = (
  tx: DbExecutor,
  kind: 'building' | 'army' | 'convoy',
  { id, worldId, ownerPlayerId }: { id: string; worldId: string; ownerPlayerId: string },
) => announceChange(tx, { kind, id, worldId, ownerId: ownerPlayerId });

export const publishBattle = (tx: DbExecutor, worldId: string, id: WorldChange['id']) =>
  announceChange(tx, { kind: 'battle', id, worldId, ownerId: null });

export const publishToPlayer = async <E extends keyof ServerToClientEvents>(
  tx: DbExecutor,
  playerId: string,
  event: E,
  payload: RealtimeMessage<E>['payload'],
) => announce(tx, { room: socketRooms.player(playerId), event, payload });

/** Tells a player to reload what is in some of their buildings. */
export const publishStocks = (tx: DbExecutor, playerId: string, buildingIds: readonly string[]) =>
  publishToPlayer(tx, playerId, 'player.stocks.changed', { buildingIds: [...buildingIds] });
