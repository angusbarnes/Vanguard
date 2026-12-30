import { createDatabase } from '@vanguard/db';
import { loadDefaultDefinitions } from '@vanguard/game-engine';
import { loadConfig } from '../config';
import { seedDatabase } from './seed-database';

/** `pnpm db:seed`: development data for an empty database. */
const config = loadConfig();
const { db, close } = createDatabase(config.DATABASE_URL, { maxConnections: 1 });
try {
  await seedDatabase(db, loadDefaultDefinitions(), config);
} finally {
  await close();
}
