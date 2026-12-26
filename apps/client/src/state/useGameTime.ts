import { useEffect, useState } from 'react';
import { gameTimeAt, type GameClock } from '@vanguard/game-engine';

/**
 * The current game time in ms, updated about once a second (more often when
 * the game runs fast). For display only: the server decides when things happen.
 */
export function useGameTime(clock: GameClock): number {
  const [now, setNow] = useState(() => gameTimeAt(clock, performance.now()));

  useEffect(() => {
    const tick = () => setNow(gameTimeAt(clock, performance.now()));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, clock.speedMultiplier > 1 ? 250 : 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [clock]);

  return now;
}
