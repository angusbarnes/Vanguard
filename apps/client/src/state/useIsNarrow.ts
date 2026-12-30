import { useSyncExternalStore } from 'react';

/** Matches the breakpoint for narrow screens in styles.css. */
const query = window.matchMedia('(max-width: 820px)');

const subscribe = (onChange: () => void) => {
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** Whether the screen is too narrow for two panels side by side, as on a phone. */
export const useIsNarrow = () => useSyncExternalStore(subscribe, () => query.matches);
