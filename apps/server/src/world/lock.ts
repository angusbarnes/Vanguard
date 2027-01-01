import { holdLock } from '@vanguard/db';
import type { ServerConfig } from '../config';

/** What the only server of a world holds for as long as it runs (spec 4.3). */
export const worldLockName = (key: string) => `world:${key}`;

/**
 * For tools that write to a world from outside. A running server has the world
 * in memory and would not notice, so there must not be one.
 */
export async function withoutServer(
  { DATABASE_URL: url, WORLD_KEY: key }: ServerConfig,
  work: () => Promise<void>,
): Promise<void> {
  const lock = await holdLock(url, worldLockName(key));
  if (!lock) {
    throw new Error(
      `The server of "${key}" is running and has the world in memory. Stop it first.`,
    );
  }
  try {
    await work();
  } finally {
    await lock.release();
  }
}
