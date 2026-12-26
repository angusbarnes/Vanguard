import { pino } from 'pino';
import { createDatabase } from '@vanguard/db';
import { loadDefaultDefinitions } from '@vanguard/game-engine';
import { systemWallClock } from '../clock/wall-clock';
import { loadConfig } from '../config';
import type { GameContext } from '../context';
import { PeriodicTaskRunner } from '../workers/periodic';
import { createWorkerTasks } from '../workers/tasks';
import { prepareGameData } from '../world/state';
import { loggerOptions } from './logger';

/**
 * Entry point for the background worker process (spec 4.2, 19).
 *
 * Runs separately from the API server but shares the same codebase and
 * domain logic. It holds no state that cannot be rebuilt from the database,
 * so it can be restarted at any time.
 */
const config = loadConfig();
const options = loggerOptions(config);
const log = pino({ ...(typeof options === 'object' ? options : {}), name: 'worker' });

const definitions = loadDefaultDefinitions(); // fails fast on invalid game data
const { db, close: closeDb } = createDatabase(config.DATABASE_URL, { maxConnections: 5 });
const ctx: GameContext = { db, definitions, wallClock: systemWallClock };
await prepareGameData(ctx, config);
const runner = new PeriodicTaskRunner(createWorkerTasks(ctx, config, log), log);

const shutdown = async (signal: string) => {
  log.info({ signal }, 'Shutting down worker');
  await runner.stop();
  await closeDb();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

runner.start();
log.info('Worker started');
