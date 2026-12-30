import { describe, expect, it } from 'vitest';
import { DAY_MS, HOUR_MS } from '../clock/game-clock';
import { incomeBetween } from './income';

const PER_DAY = { wood: 10, iron: 7 };

describe('daily income', () => {
  it('pays the whole amount per day, one unit at a time', () => {
    const start = 1234;
    expect(incomeBetween(PER_DAY, { start, from: start, until: start + DAY_MS })).toEqual(PER_DAY);
    expect(incomeBetween(PER_DAY, { start, from: start, until: start + 2 * HOUR_MS })).toEqual({});
    expect(incomeBetween(PER_DAY, { start, from: start, until: start + 3 * HOUR_MS })).toEqual({
      wood: 1,
    });
  });

  it('adds up to the same total however often it is paid', () => {
    const total: Record<string, number> = {};
    for (let hour = 0; hour < 72; hour++) {
      const paid = incomeBetween(PER_DAY, {
        start: 0,
        from: hour * HOUR_MS,
        until: (hour + 1) * HOUR_MS,
      });
      for (const [id, n] of Object.entries(paid)) total[id] = (total[id] ?? 0) + n;
    }
    expect(total).toEqual({ wood: 30, iron: 21 });
  });
});
