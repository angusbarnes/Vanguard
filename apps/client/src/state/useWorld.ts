import { useCallback, useEffect, useState } from 'react';
import { fetchWorld, fetchWorldTiles } from '../api/world';
import { WorldMapData } from '../game/map/WorldMapData';

export type WorldState =
  | { status: 'loading' }
  | { status: 'ready'; world: WorldMapData }
  | { status: 'error'; message: string };

/**
 * Loads the world summary and full tile snapshot. The MVP world
 * (128x128) is the largest that fits in one request (~210 KB); bounding-box loading
 * (spec 20.2) is available for larger worlds.
 */
export function useWorld(): WorldState & { reload: () => void } {
  const [state, setState] = useState<WorldState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchWorld(), fetchWorldTiles()])
      .then(([summary, tiles]) => {
        if (!cancelled) setState({ status: 'ready', world: new WorldMapData(summary, tiles) });
      })
      .catch((error: Error) => {
        if (!cancelled) setState({ status: 'error', message: error.message });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  return { ...state, reload };
}
