import type { EventEmitter } from 'node:events';
import type { Database } from '@vanguard/db';
import type { DefinitionRegistry } from '@vanguard/game-engine';
import type { ServerConfig } from './config';

/**
 * In-process events between server modules, e.g. the auth module telling the
 * realtime module to drop sockets for a revoked session. Not a game event bus:
 * persistent game events go through the database scheduler (spec 19).
 */
export interface ServerEvents {
  'session.revoked': [sessionId: string];
}

/** Dependencies shared by every module of the API server. */
export interface AppContext {
  config: ServerConfig;
  db: Database;
  definitions: DefinitionRegistry;
  events: EventEmitter<ServerEvents>;
}
