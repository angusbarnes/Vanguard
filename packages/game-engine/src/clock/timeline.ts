import { DAY_MS, gameTimeAt, type GameClock } from './game-clock';

/**
 * When things happened in the real world (spec 5.5).
 *
 * Everything in the game is dated in game time. Players want to read "yesterday
 * at 21:40", and the current settings of the clock cannot tell that: its speed
 * may have been another then. So each change of the clock is written down as a
 * pair of the two times. Between two pairs the clock ran evenly.
 */
export interface Timeline {
  /** From the start of the world to the latest change. Both times only ever grow. */
  points: readonly { realTime: number; gameTime: number }[];
  /** Since the latest change, or once the game goes on if it is paused. */
  speedMultiplier: number;
}

/** The real time (ms) of a moment in game time. During a pause, that is when it began. */
export function realTimeAt({ points, speedMultiplier }: Timeline, gameTime: number): number {
  const next = points.findIndex((p) => p.gameTime >= gameTime);
  const after = points[next];
  const before = next === -1 ? points.at(-1) : points[next - 1];
  if (!before) return gameTime + (after ? after.realTime - after.gameTime : 0);
  if (!after) return before.realTime + (gameTime - before.gameTime) / speedMultiplier;
  const part = (gameTime - before.gameTime) / (after.gameTime - before.gameTime);
  return before.realTime + part * (after.realTime - before.realTime);
}

/**
 * The game time (ms) at a real moment, past or present: how a timer that
 * follows real time (spec 5.6) finds its place among game events.
 */
export function gameTimeAtReal({ points }: Timeline, clock: GameClock, realTime: number): number {
  if (realTime >= clock.anchorRealTime) return gameTimeAt(clock, realTime);
  const next = points.findIndex((p) => p.realTime > realTime);
  const after = points[next];
  const before = points[next - 1];
  // Before the world began, or a world without a history: nothing happened yet.
  if (!after || !before) return points[0]?.gameTime ?? clock.anchorGameTime;
  const part = (realTime - before.realTime) / (after.realTime - before.realTime);
  return Math.floor(before.gameTime + part * (after.gameTime - before.gameTime));
}

/** The day of the world, counted from 1, and how much of it has passed (ms). */
export function gameDayAt(worldStart: number, gameTime: number): { day: number; time: number } {
  const elapsed = Math.max(0, gameTime - worldStart);
  return { day: Math.floor(elapsed / DAY_MS) + 1, time: elapsed % DAY_MS };
}
