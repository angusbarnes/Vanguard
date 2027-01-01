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

/** The server's real time in ms, updated every second, for what follows it (spec 5.6). */
export function useRealTime(offset: number): number {
  const [now, setNow] = useState(() => performance.now() + offset);

  useEffect(() => {
    const tick = () => setNow(performance.now() + offset);
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [offset]);

  return now;
}
