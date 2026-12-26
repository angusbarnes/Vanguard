import { describe, expect, it } from 'vitest';
import { adjustClock, gameTimeAt, nextOccurrence, type GameClock } from './game-clock';

const clock: GameClock = {
  anchorRealTime: 1_000,
  anchorGameTime: 50_000,
  speedMultiplier: 1,
  paused: false,
};

describe('game clock', () => {
  it('advances with real time, scaled by the speed multiplier', () => {
    expect(gameTimeAt(clock, 4_000)).toBe(53_000);
    expect(gameTimeAt({ ...clock, speedMultiplier: 10 }, 4_000)).toBe(80_000);
    expect(gameTimeAt({ ...clock, speedMultiplier: 0.5 }, 4_000)).toBe(51_500);
  });

  it('stands still while paused and when the real clock steps backwards', () => {
    expect(gameTimeAt({ ...clock, paused: true }, 99_000)).toBe(50_000);
    expect(gameTimeAt(clock, 0)).toBe(50_000);
  });

  it('never jumps when speed or pause changes', () => {
    const faster = adjustClock(clock, 4_000, { speedMultiplier: 60 });
    expect(gameTimeAt(faster, 4_000)).toBe(53_000);
    expect(gameTimeAt(faster, 5_000)).toBe(113_000);

    const paused = adjustClock(faster, 5_000, { paused: true });
    expect(gameTimeAt(paused, 500_000)).toBe(113_000);
    const resumed = adjustClock(paused, 500_000, { paused: false });
    expect(gameTimeAt(resumed, 500_000)).toBe(113_000);
    expect(gameTimeAt(resumed, 501_000)).toBe(173_000);
  });

  it('rejects impossible speeds', () => {
    expect(() => adjustClock(clock, 0, { speedMultiplier: 0 })).toThrow(RangeError);
    expect(() => adjustClock(clock, 0, { speedMultiplier: Number.NaN })).toThrow(RangeError);
  });

  it('finds the next interval boundary, strictly in the future', () => {
    expect(nextOccurrence(0, 60)).toBe(60);
    expect(nextOccurrence(59, 60)).toBe(60);
    expect(nextOccurrence(60, 60)).toBe(120);
  });
});
