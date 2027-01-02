import { EventEmitter } from 'node:events';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import { holdLock, type DatabaseConnection } from '@vanguard/db';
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
import { RouteService } from './routing/service';
import { TimerDesk } from './scheduler/desk';
import { worldLockName } from './world/lock';
import { attachMemory, WorldMemory } from './world/memory';
import { saveWorld, WorldQueue } from './world/queue';
import { worldRoutes } from './world/routes';
import { prepareGameData } from './world/state';
import { researchRoutes } from './research/routes';
import { LiveChannel } from './realtime/live';
import { attachRealtime, type RealtimeServer } from './realtime/socket';

export interface BuildAppOptions {
  config: ServerConfig;
  connection: DatabaseConnection;
  wallClock?: WallClock;
  logger?: FastifyServerOptions['logger'];
  /** How long to wait for another server of this world to stop, in ms. */
  waitForWorldMs?: number;
}

export interface App {
  app: FastifyInstance;
  io: RealtimeServer;
  ctx: AppContext;
}

/**
 * Builds the server without listening or starting its periodic tasks, so tests
 * can drive it with `app.inject()` against a test database.
 */
export async function buildApp(options: BuildAppOptions): Promise<App> {
  const app = Fastify({
    logger: options.logger ?? false,
    // Behind the reverse proxy in deployment (spec 25.1).
    trustProxy: true,
  });

  // Validates all game definitions at start-up; throws on bad data.
  const definitions = loadDefaultDefinitions();
  const ctx: AppContext = {
    config: options.config,
    db: options.connection.db,
    definitions,
    routes: new RouteService(definitions),
    wallClock: options.wallClock ?? systemWallClock,
    events: new EventEmitter<ServerEvents>(),
    queue: new WorldQueue(),
    memory: new WorldMemory(),
    land: new Map(),
    savesLater: options.config.SAVE_INTERVAL_MS > 0,
    timers: new TimerDesk(),
    live: new LiveChannel(),
  };

  ctx.timers.onFailure = (err, timer, willRetry) =>
    app.log.error({ err, timer, willRetry }, willRetry ? 'Timer failed' : 'Timer set aside');
  attachMemory(ctx.db, () => {
    if (ctx.queue.isMyTurn()) return ctx.memory;
    throw new Error('The world can only be read in a turn: see `readWorld`');
  });

  await claimWorld(app, ctx, options.waitForWorldMs ?? 0);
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

  const io = await attachRealtime(app, ctx);

  await app.ready();
  return { app, io, ctx };
}

/**
 * Makes this the only server of its world (spec 4.3). Two would each believe
 * that nothing changes but by their own hand. Should the connection that holds
 * the lock break, nothing may change until it is back.
 */
async function claimWorld(app: FastifyInstance, ctx: AppContext, waitMs: number): Promise<void> {
  const { WORLD_KEY: key, DATABASE_URL: url } = ctx.config;
  const lock = await holdLock(url, worldLockName(key), {
    waitMs,
    onLost: () => {
      ctx.queue.close('The world is not available at the moment. Try again in a few seconds.');
      app.log.warn({ world: key }, 'Lost the lock of the world; nothing changes until it is back');
    },
    onRegained: () => {
      // Another server may have changed the world in the meantime.
      ctx.memory.forget();
      ctx.queue.open();
      app.log.info({ world: key }, 'Got the lock of the world back');
    },
  });
  if (!lock) {
    throw new Error(
      `Another server is running this world ("${key}"). Stop it first: only one may change it.`,
    );
  }
  app.addHook('onClose', async () => {
    try {
      await ctx.routes.close();
      await saveWorld(ctx);
    } catch (err) {
      app.log.error({ err }, 'The last save failed. What it had will happen again.');
    } finally {
      await lock.release();
    }
  });
}
