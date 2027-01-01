import { createDatabase } from '@vanguard/db';
import { buildApp } from '../app';
import { loadConfig } from '../config';
import { PeriodicTaskRunner } from '../workers/periodic';
import { createWorkerTasks } from '../workers/tasks';
import { loggerOptions } from './logger';

/**
 * Entry point of the server (spec 4.2): the API, live events and the periodic
 * tasks, in one process that is the only one to change the world.
 */
const config = loadConfig();
const connection = createDatabase(config.DATABASE_URL);
const { app, ctx } = await buildApp({
  config,
  connection,
  logger: loggerOptions(config),
  // After a restart, the one before may need a moment to finish.
  waitForWorldMs: 15_000,
});
const tasks = new PeriodicTaskRunner(createWorkerTasks(ctx, config, app.log), app.log);

if (config.PASSWORD_SCHEME === 'plain') {
  app.log.warn(
    'PASSWORD_SCHEME=plain: new passwords are stored UNHASHED. Development/testing only - set PASSWORD_SCHEME=scrypt before any public deployment.',
  );
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'Shutting down');
  await tasks.stop();
  await app.close();
  await connection.close();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.API_HOST, port: config.API_PORT });
tasks.start();
