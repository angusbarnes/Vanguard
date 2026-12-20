/** Name of the httpOnly cookie carrying the session token. */
export const SESSION_COOKIE_NAME = 'vanguard_session';

/** Session lifetime. Sessions slide forward on use (see server authentication module). */
export const SESSION_TTL_DAYS = 30;

/**
 * Socket.IO event names (spec 21). Only events implemented so far are listed;
 * new events follow the `<domain>.<event>` convention.
 */
export const SOCKET_EVENTS = {
  /** Server -> client, sent once after an authenticated connection is established. */
  sessionReady: 'session.ready',
  /** Server -> client, generic player-facing notification. */
  playerNotification: 'player.notification',
} as const;

/** Server-controlled Socket.IO room names (spec 21). */
export const socketRooms = {
  world: (worldId: string) => `world:${worldId}`,
  player: (playerId: string) => `player:${playerId}`,
  battle: (battleId: string) => `battle:${battleId}`,
} as const;
