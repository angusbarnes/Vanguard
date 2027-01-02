import { useEffect, useState } from 'react';
import type { ConvoyRouteResponse } from '@vanguard/shared';
import { fetchConvoyRoute } from '../api/logistics';

/** Ways that have been asked for. Buildings do not move, and terrain does not change. */
const known = new Map<string, ConvoyRouteResponse>();

/** How a convoy would get from one building to another, by the server's reckoning. */
export function useConvoyRoute(fromId: string, toId: string): ConvoyRouteResponse | null {
  const key = `${fromId}:${toId}`;
  const [, setAnswered] = useState('');
  useEffect(() => {
    if (known.has(key)) return;
    let cancelled = false;
    fetchConvoyRoute(fromId, toId)
      .then((route) => {
        known.set(key, route);
        if (!cancelled) setAnswered(key);
      })
      .catch(console.warn);
    return () => {
      cancelled = true;
    };
  }, [key, fromId, toId]);
  return known.get(key) ?? null;
}
