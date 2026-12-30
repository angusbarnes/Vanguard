import { useCallback, useState } from 'react';
import { ITEM_IDS, RESOURCE_IDS } from '../game/definitions';

const MAX_PINS = 3;
const DEFAULT_PINS = ['wood', 'iron', 'copper'];
const PINNABLE: ReadonlySet<string> = new Set([...RESOURCE_IDS, ...ITEM_IDS]);

const storageKey = (playerId: string) => `vanguard.pinned-resources.${playerId}`;

function load(playerId: string): readonly string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(playerId)) ?? 'null');
    if (Array.isArray(saved)) {
      return saved.filter((id): id is string => PINNABLE.has(id)).slice(-MAX_PINS);
    }
  } catch {
    // Unreadable or blocked storage: the defaults will do.
  }
  return DEFAULT_PINS;
}

export interface PinnedResources {
  /** Asset ids, the one pinned longest ago first. */
  pins: readonly string[];
  toggle: (id: string) => void;
}

/** The resources a player keeps in the top bar. Saved in this browser, per player. */
export function usePinnedResources(playerId: string): PinnedResources {
  const [pins, setPins] = useState(() => load(playerId));
  const toggle = useCallback(
    (id: string) => {
      const next = pins.includes(id)
        ? pins.filter((p) => p !== id)
        : [...pins, id].slice(-MAX_PINS); // One too many pushes out the oldest.
      setPins(next);
      try {
        localStorage.setItem(storageKey(playerId), JSON.stringify(next));
      } catch {
        // Not saved, but it still applies until the page is closed.
      }
    },
    [pins, playerId],
  );
  return { pins, toggle };
}
