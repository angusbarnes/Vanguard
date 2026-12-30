import { describe, expect, it } from 'vitest';
import { formatAmounts, formatDuration, formatGameDay } from './format';

describe('formatting', () => {
  it('shows durations with their two largest units', () => {
    expect(formatDuration(12_000)).toBe('12s');
    expect(formatDuration(249_000)).toBe('4m 09s');
    expect(formatDuration(120 * 60_000)).toBe('2h');
    expect(formatDuration(125 * 60_000)).toBe('2h 05m');
    expect(formatDuration(51 * 3_600_000)).toBe('2d 3h');
    expect(formatDuration(-5)).toBe('0s');
  });

  it('shows the time of the world as a day and a time', () => {
    const start = Date.parse('2026-12-26T09:30:00Z');
    expect(formatGameDay(start, start)).toBe('Day 1, 00:00');
    expect(formatGameDay(start, start + (24 + 7) * 3_600_000 + 5 * 60_000)).toBe('Day 2, 07:05');
  });

  it('names assets, including unknown ones', () => {
    expect(formatAmounts({ iron: 120, mystery: 1 })).toBe('120 iron, 1 mystery');
  });
});
