import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { fetchChunks, fetchOverview, fetchWorld } from '../api/world';
import type { TileCoordinate } from '../game/bridge';
import { WorldMapData } from '../game/map/WorldMapData';
import { usePlay } from './play';

export type WorldState =
  | { status: 'loading' }
  | { status: 'ready'; world: WorldMapData }
  | { status: 'error'; message: string };

/** Loads what the map starts with. Its chunks follow as they are looked at. */
export function useWorld(): WorldState & { reload: () => void } {
  const [state, setState] = useState<WorldState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchWorld(), fetchOverview()])
      .then(([summary, overview]) => {
        if (cancelled) return;
        setState({ status: 'ready', world: new WorldMapData(summary, overview, fetchChunks) });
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

/** Changes whenever more, or less, of the map is known. */
export function useMapVersion(): number {
  const { world } = usePlay();
  return useSyncExternalStore(
    useCallback((listener) => world.subscribe(listener), [world]),
    () => world.version,
  );
}

/** How far from a tile the rules may look for deposits. */
const SURROUNDINGS = 5;

/** Makes sure that a tile and what is around it gets known. Returns whether it is. */
export function useKnownTile(tile: TileCoordinate | null): boolean {
  const { world } = usePlay();
  useMapVersion();
  const { x, y } = tile ?? {};
  useEffect(
    () => (x === undefined || y === undefined ? undefined : world.pin(x, y, SURROUNDINGS)),
    [world, x, y],
  );
  return !!tile && world.isKnown(tile.x, tile.y, SURROUNDINGS);
}
