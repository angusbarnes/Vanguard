import { useCallback, useState } from 'react';
import { DEFAULT_PINNED_RESOURCES, MAX_PINNED_RESOURCES } from '@vanguard/shared';
import { fetchPreferences, savePreferences } from '../api/game';

export interface PinnedResources {
  /** Asset ids, the one pinned longest ago first. */
  pins: readonly string[];
  toggle: (id: string) => void;
}

/**
 * The resources a player keeps in the top bar. The server stores them, so that
 * every device shows the same; `apply` takes what it says.
 */
export function usePinnedResources(notify: (message: string, kind: 'error') => void) {
  const [pins, setPins] = useState(DEFAULT_PINNED_RESOURCES);
  const refresh = useCallback(
    () =>
      fetchPreferences()
        .then((p) => setPins(p.pinnedResources))
        .catch(console.warn),
    [],
  );
  const toggle = useCallback(
    (id: string) => {
      const next = pins.includes(id)
        ? pins.filter((p) => p !== id)
        : [...pins, id].slice(-MAX_PINNED_RESOURCES); // One too many pushes out the oldest.
      setPins(next);
      savePreferences({ pinnedResources: next }).catch((e: unknown) => {
        notify(e instanceof Error ? e.message : 'The pin was not saved.', 'error');
        void refresh();
      });
    },
    [pins, notify, refresh],
  );
  return { pins, toggle, refresh, apply: setPins };
}
