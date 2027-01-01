import { useCallback, useState } from 'react';
import { MAX_BUILDING_IDS, type BuildingListResponse } from '@vanguard/shared';
import { fetchOwnBuildings } from '../api/game';
import { useReloader } from './useReloader';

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
 * reload the buildings that they name.
 */
export function useOwnBuildings() {
  const [own, setOwn] = useState<BuildingListResponse>(NO_BUILDINGS);
  const load = useCallback(async (wanted: ReadonlySet<string> | 'all') => {
    if (wanted === 'all') {
      setOwn(await fetchOwnBuildings());
    } else {
      const loaded = await fetchOwnBuildings([...wanted]);
      setOwn((known) => mergeOwn(known, wanted, loaded));
    }
  }, []);
  const { refreshAll, refreshSome } = useReloader(MAX_BUILDING_IDS, load);
  return { own, refreshOwn: refreshAll, refreshSome };
}
