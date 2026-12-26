/** Name of the httpOnly cookie carrying the session token. */
export const SESSION_COOKIE_NAME = 'vanguard_session';

/** Session lifetime. Sessions slide forward on use (see server authentication module). */
export const SESSION_TTL_DAYS = 30;

/** Server-controlled Socket.IO room names (spec 21). */
export const socketRooms = {
  world: (worldId: string) => `world:${worldId}`,
  player: (playerId: string) => `player:${playerId}`,
  battle: (battleId: string) => `battle:${battleId}`,
} as const;
