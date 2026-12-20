import { createDatabase } from '@vanguard/db';
import { buildApp } from '../app';
import { loadConfig } from '../config';
import { loggerOptions } from './logger';

/** Entry point for the API server process. */
const config = loadConfig();
const { db, close: closeDb } = createDatabase(config.DATABASE_URL);
const { app } = await buildApp({ config, db, logger: loggerOptions(config) });

if (config.PASSWORD_SCHEME === 'plain') {
  app.log.warn(
    'PASSWORD_SCHEME=plain: new passwords are stored UNHASHED. Development/testing only - set PASSWORD_SCHEME=scrypt before any public deployment.',
  );
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'Shutting down API server');
  await app.close();
  await closeDb();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.API_HOST, port: config.API_PORT });
