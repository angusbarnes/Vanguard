import { useCallback, useMemo, useRef } from 'react';

/** Changes that arrive together are loaded together. */
const BURST_MS = 120;

/**
 * Keeps a long list current by loading only what is said to be stale. A burst
 * of changes becomes one request, and loads run one after the other, so an old
 * answer never replaces a newer one.
 */
export function useReloader(
  /** More than this at once is not worth telling apart: everything is loaded. */
  most: number,
  /** Must stay the same function. */
  load: (wanted: ReadonlySet<string> | 'all') => Promise<void>,
) {
  const stale = useRef<Set<string> | 'all'>(new Set());
  const running = useRef<Promise<void> | null>(null);

  const run = useCallback((): Promise<void> => {
    running.current ??= (async () => {
      await new Promise((resolve) => setTimeout(resolve, BURST_MS));
      while (stale.current === 'all' || stale.current.size > 0) {
        const wanted = stale.current;
        stale.current = new Set();
        try {
          await load(wanted === 'all' || wanted.size > most ? 'all' : wanted);
        } catch (error) {
          // Not worth interrupting the player for: the connection indicator shows
          // trouble. It stays stale for the next event or reconnection.
          console.warn(error);
          stale.current = 'all';
          return;
        }
      }
    })().finally(() => (running.current = null));
    return running.current;
  }, [most, load]);

  return useMemo(
    () => ({
      refreshAll: () => {
        stale.current = 'all';
        return run();
      },
      refreshSome: (ids: readonly string[]) => {
        if (stale.current !== 'all') for (const id of ids) stale.current.add(id);
        return run();
      },
    }),
    [run],
  );
}
