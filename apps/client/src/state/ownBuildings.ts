import { useCallback, useRef, useState } from 'react';
import { MAX_BUILDING_IDS, type BuildingListResponse, type PublicBuilding } from '@vanguard/shared';
import { fetchOwnBuildings } from '../api/game';
import { fetchWorldBuildings } from '../api/world';

/** Changes that arrive together are loaded together. */
const BURST_MS = 120;
const NO_BUILDINGS: BuildingListResponse = { buildings: [], freeConstructions: [] };

/** Puts newly loaded buildings in place of what was known. Those asked for but missing are gone. */
export function mergeOwn(
  known: BuildingListResponse,
  asked: ReadonlySet<string>,
  loaded: BuildingListResponse,
): BuildingListResponse {
  return {
    buildings: [...known.buildings.filter((b) => !asked.has(b.id)), ...loaded.buildings],
    freeConstructions: loaded.freeConstructions,
  };
}

/**
 * The player's own buildings (spec 21). The full list is large, so events only
 * reload the buildings that they name; a burst of them becomes one request.
 * Loads run one after the other, so an old answer never replaces a newer one.
 */
export function useOwnBuildings() {
  const [own, setOwn] = useState<BuildingListResponse>(NO_BUILDINGS);
  const stale = useRef<Set<string> | 'all'>(new Set());
  const running = useRef<Promise<void> | null>(null);

  /** Loads everything that is stale. Failures leave it stale for the next event or reconnection. */
  const load = useCallback((): Promise<void> => {
    running.current ??= (async () => {
      await new Promise((resolve) => setTimeout(resolve, BURST_MS));
      while (stale.current === 'all' || stale.current.size > 0) {
        const wanted = stale.current;
        stale.current = new Set();
        try {
          if (wanted === 'all' || wanted.size > MAX_BUILDING_IDS) {
            setOwn(await fetchOwnBuildings());
          } else {
            const loaded = await fetchOwnBuildings([...wanted]);
            setOwn((known) => mergeOwn(known, wanted, loaded));
          }
        } catch (error) {
          // Not worth interrupting the player for: the connection indicator shows trouble.
          console.warn(error);
          stale.current = 'all';
          return;
        }
      }
    })().finally(() => (running.current = null));
    return running.current;
  }, []);

  const refreshOwn = useCallback(() => {
    stale.current = 'all';
    return load();
  }, [load]);
  const refreshSome = useCallback(
    (ids: readonly string[]) => {
      if (stale.current !== 'all') for (const id of ids) stale.current.add(id);
      return load();
    },
    [load],
  );
  return { own, refreshOwn, refreshSome };
}

type Change = { put: PublicBuilding } | { remove: string };

const apply = (all: readonly PublicBuilding[], change: Change): readonly PublicBuilding[] =>
  'put' in change
    ? [...all.filter((b) => b.id !== change.put.id), change.put]
    : all.filter((b) => b.id !== change.remove);

/**
 * Every building as anyone sees it: loaded once per connection, and then kept
 * current by the events, which carry the whole public view. Changes that come
 * while the list is loading are applied to it again, because it may be older.
 */
export function useWorldBuildings() {
  const [worldBuildings, setAll] = useState<readonly PublicBuilding[]>([]);
  const meanwhile = useRef<Change[] | null>(null);
  const latest = useRef(0);

  const refreshWorld = useCallback(async () => {
    const id = ++latest.current;
    const changes: Change[] = [];
    meanwhile.current = changes;
    try {
      const { buildings } = await fetchWorldBuildings();
      if (id === latest.current) setAll(changes.reduce(apply, buildings));
    } catch (error) {
      console.warn(error);
    } finally {
      if (id === latest.current) meanwhile.current = null;
    }
  }, []);
  const changeWorld = useCallback((change: Change) => {
    meanwhile.current?.push(change);
    setAll((all) => apply(all, change));
  }, []);
  return { worldBuildings, refreshWorld, changeWorld };
}
