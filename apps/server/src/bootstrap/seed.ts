import { createDatabase } from '@vanguard/db';
import { loadDefaultDefinitions } from '@vanguard/game-engine';
import { loadConfig } from '../config';
import { withoutServer } from '../world/lock';
import { seedDatabase } from './seed-database';

/** `pnpm db:seed`: development data for an empty database. */
const config = loadConfig();
const { db, close } = createDatabase(config.DATABASE_URL, { maxConnections: 1 });
try {
  await withoutServer(config, () => seedDatabase(db, loadDefaultDefinitions(), config));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await close();
}
