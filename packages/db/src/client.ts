import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

/** A transaction handle, for services that must run inside a caller's transaction. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Anything a query can run against: the database itself or an open transaction. */
export type DbExecutor = Database | Transaction;

export interface DatabaseConnection {
  db: Database;
  /** Subscribes to a Postgres NOTIFY channel; reconnects automatically. Returns an unsubscribe function. */
  listen: (channel: string, onMessage: (payload: string) => void) => Promise<() => Promise<void>>;
  /** Closes the underlying connection pool. */
  close: () => Promise<void>;
}

export const DEFAULT_DATABASE_URL = 'postgres://vanguard:vanguard@localhost:5433/vanguard';

export function createDatabase(
  url: string = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
  options: { maxConnections?: number } = {},
): DatabaseConnection {
  const client = postgres(url, {
    max: options.maxConnections ?? 10,
    // Silence "NOTICE" messages (e.g. from IF NOT EXISTS in migrations).
    onnotice: () => {},
  });
  const db = drizzle(client, { schema, casing: 'snake_case' });
  return {
    db,
    listen: async (channel, onMessage) => (await client.listen(channel, onMessage)).unlisten,
    close: () => client.end({ timeout: 5 }),
  };
}
