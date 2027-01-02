import type { EventEmitter } from 'node:events';
import type { Database } from '@vanguard/db';
import type { DefinitionRegistry } from '@vanguard/game-engine';
import type { WallClock } from './clock/wall-clock';
import type { ServerConfig } from './config';
import type { LiveChannel } from './realtime/live';
import type { RouteService } from './routing/service';
import type { TimerDesk } from './scheduler/desk';
import type { LandOfWorlds } from './territory/service';
import type { WorldMemory } from './world/memory';
import type { WorldQueue } from './world/queue';

/**
 * In-process events between server modules, e.g. the auth module telling the
 * realtime module to drop sockets for a revoked session. Not a game event bus:
 * what happens in the world follows from its timers (spec 19.2).
 */
export interface ServerEvents {
  'session.revoked': [sessionId: string];
}

/** What game logic needs. */
export interface GameContext {
  db: Database;
  definitions: DefinitionRegistry;
  /** Source of real time; injected so tests can step it. */
  wallClock: WallClock;
  /** Everything that changes the world takes its turn here. */
  queue: WorldQueue;
  /** The world itself. Functions reach it through the transaction they are given: see `memoryOf`. */
  memory: WorldMemory;
  /** The ways over land: see `RouteService`. */
  routes: RouteService;
  /** Whose land is whose: see `loadLand`. */
  land: LandOfWorlds;
  /** Whether what the world does by itself can be saved later (spec 4.4). */
  savesLater: boolean;
  /** Timers that fail, and whether the world is catching up. */
  timers: TimerDesk;
  /** Live events to players, once what they tell has been committed. */
  live: LiveChannel;
}

/** Dependencies shared by every module of the API server. */
export interface AppContext extends GameContext {
  config: ServerConfig;
  events: EventEmitter<ServerEvents>;
}
