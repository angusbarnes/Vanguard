import { sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { createDatabase } from '@vanguard/db';
import { SESSION_COOKIE_NAME } from '@vanguard/shared';
import { buildApp, type App } from '../../../apps/server/src/app';
import { loadConfig } from '../../../apps/server/src/config';
import { TEST_DATABASE_URL } from './database-url';

export interface TestApp extends App {
  close: () => Promise<void>;
  /** Removes all rows from every table. Call in beforeEach. */
  reset: () => Promise<void>;
}

export async function createTestApp(env: Record<string, string> = {}): Promise<TestApp> {
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: TEST_DATABASE_URL, ...env });
  const connection = createDatabase(config.DATABASE_URL, { maxConnections: 5 });
  const built = await buildApp({ config, db: connection.db });

  return {
    ...built,
    reset: async () => {
      await connection.db.execute(
        sql`truncate players, player_settings, sessions, worlds, world_tiles, tile_resource_deposits cascade`,
      );
    },
    close: async () => {
      await built.app.close();
      await connection.close();
    },
  };
}

/** Extracts the session cookie from a response as a `Cookie` request header value. */
export function sessionCookie(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (!cookie) throw new Error('Response did not set a session cookie');
  return `${cookie.name}=${cookie.value}`;
}
