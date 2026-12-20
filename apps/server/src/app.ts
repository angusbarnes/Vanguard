import { EventEmitter } from 'node:events';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import type { Database } from '@vanguard/db';
import { loadDefaultDefinitions } from '@vanguard/game-engine';
import type { ServerConfig } from './config';
import type { AppContext, ServerEvents } from './context';
import { registerErrorHandling } from './api/errors';
import { healthRoutes } from './api/health';
import { authenticationRoutes } from './authentication/routes';
import { worldRoutes } from './world/routes';
import { attachRealtime, type RealtimeServer } from './realtime/socket';

export interface BuildAppOptions {
  config: ServerConfig;
  db: Database;
  logger?: FastifyServerOptions['logger'];
}

export interface App {
  app: FastifyInstance;
  io: RealtimeServer;
  ctx: AppContext;
}

/**
 * Builds the API server without starting it, so tests can drive it with
 * `app.inject()` against a test database.
 */
export async function buildApp(options: BuildAppOptions): Promise<App> {
  const app = Fastify({
    logger: options.logger ?? false,
    // Behind the reverse proxy in deployment (spec 25.1).
    trustProxy: true,
  });

  const ctx: AppContext = {
    config: options.config,
    db: options.db,
    // Validates all game definitions at start-up; throws on bad data.
    definitions: loadDefaultDefinitions(),
    events: new EventEmitter<ServerEvents>(),
  };

  registerErrorHandling(app);
  await app.register(fastifyCookie);

  // Route modules are registered on the root instance (not encapsulated) so the
  // auth hook applies to every route.
  await authenticationRoutes(app, ctx);
  await healthRoutes(app, ctx);
  await worldRoutes(app, ctx);

  const io = attachRealtime(app, ctx);

  await app.ready();
  return { app, io, ctx };
}
