import postgres from 'postgres';

/**
 * A lock that one process holds for as long as it runs, for what only one may
 * do at a time. It belongs to a connection of its own: when that is gone, for
 * whatever reason, PostgreSQL gives the lock to the next who asks.
 */
export interface HeldLock {
  release: () => Promise<void>;
}

export interface LockOptions {
  /** How long to wait for another process to let go, in ms. */
  waitMs?: number;
  /** The connection broke, so another process may have the lock now. It tries to get it back. */
  onLost?: () => void;
  onRegained?: () => void;
}

const RETRY_MS = 250;
const pause = () => new Promise((resolve) => setTimeout(resolve, RETRY_MS));

/** Null if somebody else has it and does not let go in time. */
export async function holdLock(
  url: string,
  name: string,
  { waitMs = 0, onLost, onRegained }: LockOptions = {},
): Promise<HeldLock | null> {
  let held = false;
  let released = false;

  const client = postgres(url, {
    max: 1,
    // The library would otherwise replace the connection now and then, and lose the lock.
    max_lifetime: null,
    idle_timeout: 0,
    onnotice: () => {},
    onclose: () => {
      if (!held || released) return;
      held = false;
      onLost?.();
      void regain();
    },
  });

  const attempt = async () => {
    const [row] = await client<{ locked: boolean }[]>`
      select pg_try_advisory_lock(hashtextextended(${name}, 0)) as locked`;
    held = row?.locked === true;
    return held;
  };

  const regain = async () => {
    while (!released) {
      if (await attempt().catch(() => false)) {
        onRegained?.();
        return;
      }
      await pause();
    }
  };

  const release = async () => {
    released = true;
    await client.end({ timeout: 5 });
  };

  try {
    const deadline = performance.now() + waitMs;
    while (!(await attempt())) {
      if (performance.now() >= deadline) {
        await release();
        return null;
      }
      await pause();
    }
  } catch (error) {
    await release();
    throw error;
  }
  return { release };
}

/**
 * Takes a lock from whoever has it, by cutting every other connection to the
 * database. Only for tools that are about to delete everything in it.
 */
export async function seizeLock(url: string, name: string): Promise<HeldLock> {
  const holder = postgres(url, { max: 1, max_lifetime: null, idle_timeout: 0, onnotice: () => {} });
  const cutter = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [own] = await holder<{ pid: number }[]>`select pg_backend_pid() as pid`;
    let held = false;
    // It waits in line, and so comes before a server that reconnects.
    const taken = holder`select pg_advisory_lock(hashtextextended(${name}, 0))`.then(() => {
      held = true;
    });
    while (!held) {
      await cutter`
        select pg_terminate_backend(pid) from pg_stat_activity
        where datname = current_database() and pid not in (pg_backend_pid(), ${own!.pid})`;
      await Promise.race([taken, pause()]);
    }
    return { release: () => holder.end({ timeout: 5 }) };
  } catch (error) {
    await holder.end({ timeout: 5 });
    throw error;
  } finally {
    await cutter.end({ timeout: 5 });
  }
}
