/**
 * Game clock maths (spec 5.1).
 *
 * All instants are integer milliseconds since the Unix epoch. "Real" is the
 * server's wall clock; "game" is the world's virtual clock. This module never
 * reads a clock itself: callers pass the real time in.
 */
export interface GameClock {
  anchorRealTime: number;
  anchorGameTime: number;
  speedMultiplier: number;
  paused: boolean;
}

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** The game time at a real instant. Never runs backwards past the anchor. */
export function gameTimeAt(clock: GameClock, realNow: number): number {
  if (clock.paused) return clock.anchorGameTime;
  const elapsed = Math.max(0, realNow - clock.anchorRealTime);
  return clock.anchorGameTime + Math.floor(elapsed * clock.speedMultiplier);
}

/**
 * Applies new settings from `realNow` onwards. The clock is re-anchored under
 * the old settings first, so game time never jumps.
 */
export function adjustClock(
  clock: GameClock,
  realNow: number,
  change: { speedMultiplier?: number | undefined; paused?: boolean | undefined },
): GameClock {
  const speedMultiplier = change.speedMultiplier ?? clock.speedMultiplier;
  if (!(speedMultiplier > 0) || !Number.isFinite(speedMultiplier)) {
    throw new RangeError(`Invalid game speed: ${speedMultiplier}`);
  }
  return {
    anchorRealTime: Math.max(realNow, clock.anchorRealTime),
    anchorGameTime: gameTimeAt(clock, realNow),
    speedMultiplier,
    paused: change.paused ?? clock.paused,
  };
}

/** The first multiple of `intervalMs` strictly after `gameTime`. */
export function nextOccurrence(gameTime: number, intervalMs: number): number {
  return (Math.floor(gameTime / intervalMs) + 1) * intervalMs;
}
