import type { CurrentPlayer } from '../schemas/auth';

/** Payload of the `session.ready` socket event. */
export interface SessionReadyPayload {
  player: CurrentPlayer;
  /** Server wall-clock time (ISO 8601). Replaced by authoritative game time once the game clock exists. */
  serverTime: string;
}

export interface PlayerNotificationPayload {
  message: string;
}

/** Typed Socket.IO event maps shared by client and server. */
export interface ServerToClientEvents {
  'session.ready': (payload: SessionReadyPayload) => void;
  'player.notification': (payload: PlayerNotificationPayload) => void;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- no client->server events yet
export interface ClientToServerEvents {}
