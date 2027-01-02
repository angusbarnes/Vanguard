import { useEffect, useState } from 'react';
import type { ArmyRouteResponse } from '@vanguard/shared';
import { fetchArmyRoutes } from '../api/armies';
import { armyPosition, tileOf } from '../game/armies';
import type { Goal, Way } from '../game/orders';
import { useNow, usePlay } from './play';

/** Ways that have been asked for. Terrain does not change. */
const known = new Map<string, ReadonlyMap<string, Way>>();
const REMEMBERED = 200;
const NONE: ReadonlyMap<string, Way> = new Map();

/** A short rest, so that moving the pointer over the map does not ask for every tile. */
const PAUSE_MS = 150;

/**
 * How each of the player's armies would get to a goal, by army id. Empty until
 * the server has answered.
 */
export function useArmyRoutes(goal: Goal | null): ReadonlyMap<string, Way> {
  const { game, playerId } = usePlay();
  const now = useNow();
  const [, setAnswered] = useState('');
  const query = goal && {
    x: goal.to.x.toFixed(2),
    y: goal.to.y.toFixed(2),
    range: String(goal.range),
    onLand: String(goal.onLand),
  };
  // An answer holds for as long as every army stays on the tile it is on.
  const starts = game.armies
    .filter((a) => a.ownerId === playerId)
    .map((a) => {
      const { x, y } = tileOf(armyPosition(a, now));
      return `${a.id}@${x},${y}`;
    });
  const url = query && new URLSearchParams(query).toString();
  const key = url === null ? null : `${url}|${starts.join(';')}`;

  useEffect(() => {
    if (key === null || url === null || known.has(key)) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetchArmyRoutes(url)
        .then(({ routes }: ArmyRouteResponse) => {
          if (known.size >= REMEMBERED) known.clear();
          known.set(key, new Map(routes.map((r) => [r.armyId, r])));
          if (!cancelled) setAnswered(key);
        })
        .catch(console.warn);
    }, PAUSE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, url]);

  return (key !== null && known.get(key)) || NONE;
}
