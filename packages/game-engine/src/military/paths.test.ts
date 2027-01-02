import { describe, expect, it } from 'vitest';
import { HOUR_MS } from '../clock/game-clock';
import { firstContact, interceptLeg } from './encounters';
import { legThrough, positionAt, standingAt, wayAhead } from './movement';

/** Journeys that turn on the way (spec 12.8). */

/** Four tiles east, then four south, at a tile an hour. */
const leg = legThrough(
  [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
  ],
  0,
  1,
);

it('keeps its speed all the way round', () => {
  expect(leg.arrivalAt).toBe(8 * HOUR_MS);
  expect(positionAt(leg, 2 * HOUR_MS)).toEqual({ x: 2, y: 0 });
  expect(positionAt(leg, 4 * HOUR_MS)).toEqual({ x: 4, y: 0 });
  expect(positionAt(leg, 6 * HOUR_MS)).toEqual({ x: 4, y: 2 });
});

it('has only the turns that are still ahead', () => {
  expect(wayAhead(leg, HOUR_MS)).toEqual([
    { x: 1, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
  ]);
  expect(wayAhead(leg, 5 * HOUR_MS)).toEqual([
    { x: 4, y: 1 },
    { x: 4, y: 4 },
  ]);
});

describe('meetings', () => {
  it('are found after a turn', () => {
    const waiting = standingAt({ x: 4, y: 3 }, 0);
    expect(firstContact(leg, waiting, 1, 0)).toBe(6 * HOUR_MS);
    // Nothing on the straight line between the two ends.
    expect(firstContact(leg, standingAt({ x: 1, y: 3 }, 0), 1, 0)).toBeNull();
  });

  it('can be aimed at beyond a turn', () => {
    const chase = interceptLeg({ x: 8, y: 2 }, 1, leg, 0, 0);
    expect(chase.destination.x).toBeCloseTo(4);
    const meeting = positionAt(leg, chase.arrivalAt);
    expect(meeting.x).toBeCloseTo(chase.destination.x, 3);
    expect(meeting.y).toBeCloseTo(chase.destination.y, 3);
  });
});
