import type { EventEmitter } from 'node:events';
import type { Database } from '@vanguard/db';
import type { DefinitionRegistry } from '@vanguard/game-engine';
import type { WallClock } from './clock/wall-clock';
import type { ServerConfig } from './config';

/**
 * In-process events between server modules, e.g. the auth module telling the
 * realtime module to drop sockets for a revoked session. Not a game event bus:
 * persistent game events go through the database scheduler (spec 19).
 */
export interface ServerEvents {
  'session.revoked': [sessionId: string];
}

/** What game logic needs. Shared by the API server and the background worker. */
export interface GameContext {
  db: Database;
  definitions: DefinitionRegistry;
  /** Source of real time; injected so tests can step it. */
  wallClock: WallClock;
}

/** Dependencies shared by every module of the API server. */
export interface AppContext extends GameContext {
  config: ServerConfig;
  events: EventEmitter<ServerEvents>;
}
