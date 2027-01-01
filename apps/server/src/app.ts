import { EventEmitter } from 'node:events';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import type { DatabaseConnection } from '@vanguard/db';
import { loadDefaultDefinitions } from '@vanguard/game-engine';
import type { ServerConfig } from './config';
import type { AppContext, ServerEvents } from './context';
import { registerErrorHandling } from './api/errors';
import { healthRoutes } from './api/health';
import { adminRoutes } from './administration/routes';
import { armyRoutes } from './armies/routes';
import { assetRoutes } from './assets/routes';
import { authenticationRoutes } from './authentication/routes';
import { battleRoutes } from './battles/routes';
import { buildingRoutes } from './buildings/routes';
import { intelligenceRoutes } from './intelligence/routes';
import { logisticsRoutes } from './logistics/routes';
import { bankRoutes } from './bank/routes';
import { marketRoutes } from './market/routes';
import { tradeRoutes } from './trade/routes';
import { systemWallClock, type WallClock } from './clock/wall-clock';
import { preferenceRoutes } from './preferences/routes';
import { worldRoutes } from './world/routes';
import { prepareGameData } from './world/state';
import { researchRoutes } from './research/routes';
import { attachRealtime, type RealtimeServer } from './realtime/socket';

export interface BuildAppOptions {
  config: ServerConfig;
  connection: DatabaseConnection;
  wallClock?: WallClock;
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
    db: options.connection.db,
    // Validates all game definitions at start-up; throws on bad data.
    definitions: loadDefaultDefinitions(),
    wallClock: options.wallClock ?? systemWallClock,
    events: new EventEmitter<ServerEvents>(),
  };

  await prepareGameData(ctx, options.config);

  registerErrorHandling(app);
  await app.register(fastifyCookie);

  // Route modules are registered on the root instance (not encapsulated) so the
  // auth hook applies to every route.
  await authenticationRoutes(app, ctx);
  await healthRoutes(app, ctx);
  await preferenceRoutes(app, ctx);
  await worldRoutes(app, ctx);
  await assetRoutes(app, ctx);
  await buildingRoutes(app, ctx);
  await logisticsRoutes(app, ctx);
  await intelligenceRoutes(app, ctx);
  await tradeRoutes(app, ctx);
  await marketRoutes(app, ctx);
  await bankRoutes(app, ctx);
  await researchRoutes(app, ctx);
  await armyRoutes(app, ctx);
  await battleRoutes(app, ctx);
  await adminRoutes(app, ctx);

  const io = await attachRealtime(app, ctx, options.connection.listen);

  await app.ready();
  return { app, io, ctx };
}
