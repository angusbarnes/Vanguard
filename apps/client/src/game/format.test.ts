import { describe, expect, it } from 'vitest';
import { formatAmounts, formatDuration } from './format';

describe('formatting', () => {
  it('shows durations with their two largest units', () => {
    expect(formatDuration(12_000)).toBe('12s');
    expect(formatDuration(249_000)).toBe('4m 09s');
    expect(formatDuration(120 * 60_000)).toBe('2h');
    expect(formatDuration(125 * 60_000)).toBe('2h 05m');
    expect(formatDuration(51 * 3_600_000)).toBe('2d 3h');
    expect(formatDuration(-5)).toBe('0s');
  });

  it('names assets, including unknown ones', () => {
    expect(formatAmounts({ iron: 120, mystery: 1 })).toBe('120 iron, 1 mystery');
  });
});
