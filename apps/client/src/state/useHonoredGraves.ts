import { useCallback, useState } from 'react';

/** Far more than the server lists, so a cleared grave never comes back. */
const MAX_REMEMBERED = 500;

const storageKey = (playerId: string) => `vanguard.honored-graves.${playerId}`;

function load(playerId: string): readonly string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(playerId)) ?? 'null');
    if (Array.isArray(saved)) return saved.filter((id): id is string => typeof id === 'string');
  } catch {
    // Unreadable or blocked storage: every grave shows again.
  }
  return [];
}

export interface HonoredGraves {
  has: (battleId: string) => boolean;
  /** Takes the grave of a battle off this player's map. */
  honor: (battleId: string) => void;
}

/** Graves the player has cleared. Saved in this browser, per player; the server does not know. */
export function useHonoredGraves(playerId: string): HonoredGraves {
  const [ids, setIds] = useState(() => load(playerId));
  const has = useCallback((id: string) => ids.includes(id), [ids]);
  const honor = useCallback(
    (id: string) => {
      const next = [...ids.filter((other) => other !== id), id].slice(-MAX_REMEMBERED);
      setIds(next);
      try {
        localStorage.setItem(storageKey(playerId), JSON.stringify(next));
      } catch {
        // Not saved, but it still applies until the page is closed.
      }
    },
    [ids, playerId],
  );
  return { has, honor };
}
