import { sql } from 'drizzle-orm';
import { createDatabase, runMigrations } from '@vanguard/db';
import { TEST_DATABASE_URL } from './helpers/database-url';

/**
 * Runs once before the integration suite: wipes the test database and applies
 * every migration from scratch, so tests always run against the current schema.
 */
export default async function setup(): Promise<void> {
  const { db, close } = createDatabase(TEST_DATABASE_URL, { maxConnections: 1 });
  try {
    await db.execute(sql`drop schema if exists public cascade`);
    await db.execute(sql`drop schema if exists drizzle cascade`);
    await db.execute(sql`create schema public`);
  } catch (error) {
    throw new Error(
      `Cannot reach the test database at ${TEST_DATABASE_URL}. Is it running? (docker compose up -d db)`,
      { cause: error },
    );
  } finally {
    await close();
  }
  await runMigrations(TEST_DATABASE_URL);
}
