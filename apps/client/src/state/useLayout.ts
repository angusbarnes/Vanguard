import { useSyncExternalStore } from 'react';

/**
 * Phones and tablets get the compact layout: a bar at the thumb, windows that
 * cover the screen, and a sheet for what is selected. A phone on its side is
 * wide but very low, so it keeps the panels at the sides. Matches styles/layout.css.
 */
const COMPACT = '(max-width: 640px), (max-width: 1023px) and (min-height: 521px)';
const query = window.matchMedia(COMPACT);

const subscribe = (onChange: () => void) => {
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export const useIsCompact = () => useSyncExternalStore(subscribe, () => query.matches);

/** Whether the screen is so low that nothing should lie over the map unasked. */
export const isLow = () => window.innerHeight <= 520;

/** Whether a wide window leaves room for the panel of what is selected. */
export const hasRoomForBoth = () => window.innerWidth >= 1360;
