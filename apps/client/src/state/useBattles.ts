import { useCallback, useState } from 'react';
import { MAX_BATTLE_IDS, type Battle } from '@vanguard/shared';
import { fetchBattles } from '../api/battles';
import { useReloader } from './useReloader';

/** Battles in progress, then finished ones, newest first: as the server lists them. */
const inOrder = (a: Battle, b: Battle): number =>
  Number(a.completedAt !== null) - Number(b.completedAt !== null) ||
  Date.parse(b.completedAt ?? b.startedAt) - Date.parse(a.completedAt ?? a.startedAt);

/** The battles that the player may want to see. Events only reload those that they name. */
export function useBattles() {
  const [battles, setBattles] = useState<readonly Battle[]>([]);
  const load = useCallback(async (wanted: ReadonlySet<string> | 'all') => {
    if (wanted === 'all') {
      setBattles((await fetchBattles()).battles);
    } else {
      const loaded = (await fetchBattles([...wanted])).battles;
      setBattles((known) => [...known.filter((b) => !wanted.has(b.id)), ...loaded].sort(inOrder));
    }
  }, []);
  const { refreshAll, refreshSome } = useReloader(MAX_BATTLE_IDS, load);
  return { battles, refreshBattles: refreshAll, refreshSomeBattles: refreshSome };
}
