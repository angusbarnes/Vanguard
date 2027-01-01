import { sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { createDatabase } from '@vanguard/db';
import { SESSION_COOKIE_NAME } from '@vanguard/shared';
import { buildApp, type App } from '../../../apps/server/src/app';
import type { WallClock } from '../../../apps/server/src/clock/wall-clock';
import { loadConfig } from '../../../apps/server/src/config';
import { TEST_DATABASE_URL } from './database-url';

/** Real time under the test's control, so hours of game time pass instantly. */
export class ManualClock implements WallClock {
  private static readonly START = Date.parse('2030-01-01T00:00:00Z');
  private time = ManualClock.START;
  now(): Date {
    return new Date(this.time);
  }
  reset(): void {
    this.time = ManualClock.START;
  }
  advanceHours(hours: number): void {
    this.time += Math.round(hours * 3_600_000);
  }
}

export interface TestApp extends App {
  clock: ManualClock;
  close: () => Promise<void>;
  /** Resets the clock and removes all rows from every table except the static asset definitions. Call in beforeEach. */
  reset: () => Promise<void>;
}

/**
 * With `paidProducers`, only the first capital is free, as in the scenarios that
 * are about paying and waiting for a mine or lumbermill.
 */
export async function createTestApp(
  env: Record<string, string> = {},
  options: { paidProducers?: boolean } = {},
): Promise<TestApp> {
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: TEST_DATABASE_URL, ...env });
  const connection = createDatabase(config.DATABASE_URL, { maxConnections: 5 });
  const clock = new ManualClock();
  const built = await buildApp({ config, connection, wallClock: clock }).catch(async (error) => {
    await connection.close();
    throw error;
  });
  if (options.paidProducers) {
    const { definitions } = built.ctx;
    built.ctx.definitions = {
      ...definitions,
      buildings: new Map(
        [...definitions.buildings].map(([id, b]) => [
          id,
          { ...b, construction: { ...b.construction, freeFirst: id === 'capital' } },
        ]),
      ),
    };
  }

  return {
    ...built,
    clock,
    reset: async () => {
      clock.reset();
      await connection.db.execute(
        // Cascades to everything that references them: sessions, tiles, the ledger, buildings...
        sql`truncate players, worlds cascade`,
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
