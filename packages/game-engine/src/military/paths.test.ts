import { describe, expect, it } from 'vitest';
import { HOUR_MS } from '../clock/game-clock';
import { cutWithin, firstContact, interceptLeg, leavesCircleAt } from './encounters';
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

it('leaves a circle on the piece that goes out of it', () => {
  expect(leavesCircleAt(leg, { x: 0, y: 0 }, 5)).toBe(7 * HOUR_MS);
  expect(leavesCircleAt(leg, { x: 2, y: 2 }, 10)).toBeNull();
});

it('is cut where it first comes within reach of a place', () => {
  const way = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
  ];
  expect(cutWithin(way, { x: 4, y: 3 }, 1)).toEqual([
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 2 },
  ]);
  expect(cutWithin(way, { x: 20, y: 20 }, 1)).toEqual(way);
});

describe('over land', () => {
  /** Round a wall that stands between two places. */
  const round = (from: { x: number; y: number }, to: { x: number; y: number }) => [
    from,
    { x: 0, y: 10 },
    to,
  ];

  it('goes round to meet a target that stands', () => {
    const chase = interceptLeg({ x: -5, y: 0 }, 1, standingAt({ x: 5, y: 0 }, 0), 0, 0, round);
    expect(chase.via).toEqual([{ x: 0, y: 10 }]);
    expect(chase.destination).toEqual({ x: 5, y: 0 });
    expect(chase.arrivalAt).toBeGreaterThan(22 * HOUR_MS);
  });

  it('meets a moving target further on, where the way is longer', () => {
    const target = legThrough(
      [
        { x: 5, y: 0 },
        { x: 105, y: 0 },
      ],
      0,
      0.2,
    );
    const straight = interceptLeg({ x: -5, y: 0 }, 1, target, 0, 0);
    const chase = interceptLeg({ x: -5, y: 0 }, 1, target, 0, 0, round);
    expect(chase.destination.x).toBeGreaterThan(straight.destination.x);
    expect(chase.arrivalAt).toBeLessThanOrEqual(target.arrivalAt);
    // The target is not past it when it gets there.
    expect(positionAt(target, chase.arrivalAt).x).toBeLessThanOrEqual(chase.destination.x + 0.01);
  });
});
