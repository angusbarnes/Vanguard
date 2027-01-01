import { describe, expect, it } from 'vitest';
import {
  compactNumbers,
  formatAmounts,
  formatCompact,
  formatDuration,
  formatGameDay,
  formatShort,
} from './format';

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

  it('shortens large amounts without promising more than there is', () => {
    expect(formatCompact(9_999)).toBe('9999');
    expect(formatCompact(12_390)).toBe('12.3K');
    expect(formatCompact(1_999_999)).toBe('1.9M');
  });
});

it('keeps numbers short where two have to fit', () => {
  expect([950, 9999, 12_579, 123_456, 1_259_000].map(formatShort)).toEqual([
    '950',
    '9999',
    '12.5K',
    '123K',
    '1.25M',
  ]);
});

it('shortens long numbers in a text, but not coordinates', () => {
  expect(compactNumbers('Sold 379000 × Iron for 1,250,000 coins')).toBe(
    'Sold 379K × Iron for 1.2M coins',
  );
  expect(compactNumbers('Taken out of Warehouse (12, 3450)')).toBe(
    'Taken out of Warehouse (12, 3450)',
  );
});
