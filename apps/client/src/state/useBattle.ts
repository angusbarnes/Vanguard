import { useEffect, useState } from 'react';
import type { Battle } from '@vanguard/shared';
import { fetchBattle } from '../api/battles';

/** A battle by id: from the list, or from the server when it is too old to be in there. */
export function useBattle(battles: readonly Battle[], id: string | null): Battle | null {
  const [fetched, setFetched] = useState<Battle | null>(null);
  const listed = battles.find((b) => b.id === id);
  const missingId = id !== null && !listed ? id : null;
  useEffect(() => {
    if (missingId === null) return;
    let cancelled = false;
    fetchBattle(missingId)
      .then((r) => !cancelled && setFetched(r.battle))
      .catch(console.warn);
    return () => {
      cancelled = true;
    };
  }, [missingId]);
  return listed ?? (fetched?.id === id ? fetched : null);
}
