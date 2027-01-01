import { describe, expect, it } from 'vitest';
import { adjustClock, DAY_MS, gameTimeAt, HOUR_MS, type GameClock } from './game-clock';
import { gameDayAt, gameTimeAtReal, realTimeAt, type Timeline } from './timeline';

describe('the timeline of a world', () => {
  // Every change of the clock adds a point, exactly as the server does it.
  let clock: GameClock = {
    anchorRealTime: 0,
    anchorGameTime: 0,
    speedMultiplier: 1,
    paused: false,
  };
  const points = [{ realTime: 0, gameTime: 0 }];
  const history: { until: number; clock: GameClock }[] = [];
  for (const [realTime, change] of [
    [1_000, { speedMultiplier: 60 }],
    [2_000, { paused: true }],
    [5_000, { paused: false }],
    [6_000, { speedMultiplier: 0.5 }],
  ] as const) {
    history.push({ until: realTime, clock });
    clock = adjustClock(clock, realTime, change);
    points.push({ realTime, gameTime: clock.anchorGameTime });
  }
  history.push({ until: Infinity, clock });
  const timeline: Timeline = { points, speedMultiplier: clock.speedMultiplier };

  it('finds the real time again, whatever the speed was', () => {
    for (const real of [0, 400, 1_000, 1_250, 1_999, 5_500, 6_000, 9_000]) {
      const then = history.find((h) => real <= h.until)!.clock;
      expect(realTimeAt(timeline, gameTimeAt(then, real))).toBeCloseTo(real, 6);
    }
  });

  it('finds the game time of a real moment, past or present', () => {
    for (const real of [0, 400, 1_000, 1_999, 3_000, 5_500, 6_000, 9_000]) {
      const then = history.find((h) => real <= h.until)!.clock;
      expect(gameTimeAtReal(timeline, clock, real)).toBe(gameTimeAt(then, real));
    }
  });

  it('dates what happened at the moment of a pause to its beginning', () => {
    expect(realTimeAt(timeline, points[2]!.gameTime)).toBe(2_000);
  });

  it('copes with times before the world began', () => {
    const later = { points: [{ realTime: 900, gameTime: 500 }], speedMultiplier: 10 };
    expect(realTimeAt(later, 400)).toBe(800);
    expect(realTimeAt(later, 600)).toBe(910);
  });
});

it('counts days from the start of the world', () => {
  expect(gameDayAt(5_000, 5_000)).toEqual({ day: 1, time: 0 });
  expect(gameDayAt(5_000, 4_000)).toEqual({ day: 1, time: 0 });
  expect(gameDayAt(5_000, 5_000 + 2 * DAY_MS + HOUR_MS)).toEqual({ day: 3, time: HOUR_MS });
});
