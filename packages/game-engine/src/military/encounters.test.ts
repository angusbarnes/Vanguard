import { describe, expect, it } from 'vitest';
import { HOUR_MS } from '../clock/game-clock';
import { createRandom } from '../world/random';
import { areaOf, comeNear, firstContact, interceptLeg, leavesCircleAt } from './encounters';
import { distanceBetween, positionAt, standingAt, type MovementLeg } from './movement';

const leg = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  departureAt: number,
  arrivalAt: number,
): MovementLeg => ({
  start: { x: x1, y: y1 },
  destination: { x: x2, y: y2 },
  departureAt,
  arrivalAt,
});

describe('meeting', () => {
  it('finds the exact moment two armies come within range', () => {
    // Head-on from 20 tiles apart, each 1 tile per second.
    const a = leg(0, 0, 20, 0, 0, 20_000);
    const b = leg(20, 0, 0, 0, 0, 20_000);
    expect(firstContact(a, b, 2, 0)).toBe(9_000);
  });

  it('finds armies that would slip past each other between two scans', () => {
    const fast = leg(0, 0, 1000, 0, 0, 1_000);
    expect(firstContact(fast, standingAt({ x: 500, y: 1 }, 0), 2, 0)).toBeCloseTo(499, -1);
  });

  it('reports nobody when they pass at a distance, or when only the line would reach', () => {
    expect(firstContact(leg(0, 0, 20, 0, 0, 9), standingAt({ x: 10, y: 3 }, 0), 2, 0)).toBeNull();
    expect(firstContact(leg(0, 0, 5, 0, 0, 9), standingAt({ x: 10, y: 0 }, 0), 2, 0)).toBeNull();
  });

  it('is never ruled out for armies that do meet', () => {
    const random = createRandom(11);
    const any = () => random() * 30;
    let met = 0;
    let apart = 0;
    for (let i = 0; i < 2000; i++) {
      const a = leg(any(), any(), any(), any(), 0, 1 + any() * 1000);
      const b = leg(any(), any(), any(), any(), 0, 1 + any() * 1000);
      const near = comeNear(areaOf(a), areaOf(b), 2);
      if (firstContact(a, b, 2, 0) !== null) {
        expect(near).toBe(true);
        met++;
      } else if (!near) apart++;
    }
    expect(met).toBeGreaterThan(50);
    expect(apart).toBeGreaterThan(50);
  });

  it('starts looking at the given moment', () => {
    const near = standingAt({ x: 1, y: 0 }, 0);
    expect(firstContact(standingAt({ x: 0, y: 0 }, 0), near, 2, 700)).toBe(700);
    // Within range at first, but far apart by the time that counts.
    expect(firstContact(leg(0, 0, -50, 0, 0, 1_000), near, 2, 500)).toBeNull();
  });

  it('agrees with stepping through time', () => {
    const random = createRandom(42);
    const n = (max: number) => random() * max;
    for (let i = 0; i < 300; i++) {
      const a = leg(n(20), n(20), n(20), n(20), n(500), 500 + n(1500));
      const b = leg(n(20), n(20), n(20), n(20), n(500), 500 + n(1500));
      const from = Math.round(n(600));
      let stepped: number | null = null;
      for (let time = from; time <= 2_100 && stepped === null; time++) {
        if (distanceBetween(positionAt(a, time), positionAt(b, time)) <= 2) stepped = time;
      }
      const found = firstContact(a, b, 2, from);
      // Stepping can miss a brush that lasts less than a step; the exact answer cannot.
      if (stepped !== null) expect(Math.abs((found ?? -99) - stepped)).toBeLessThanOrEqual(1);
    }
  });
});

describe('leaving a battle', () => {
  it('happens at the edge, however far the journey goes on', () => {
    const at = leavesCircleAt(leg(1, 0, 11, 0, 0, 10_000), { x: 0, y: 0 }, 2);
    expect(at).toBe(1_000);
    // Through the middle and out on the other side.
    expect(leavesCircleAt(leg(-1, 0, 9, 0, 0, 10_000), { x: 0, y: 0 }, 2)).toBe(3_000);
  });
  it('never happens when the destination is inside', () => {
    expect(leavesCircleAt(leg(1, 0, -1, 0, 0, 10), { x: 0, y: 0 }, 2)).toBeNull();
  });
});

describe('interception', () => {
  const speed = 10;
  const now = 0;
  const meet = (target: MovementLeg, notBefore = 0) => {
    const course = interceptLeg({ x: 0, y: 0 }, speed, target, now, notBefore);
    return { course, there: positionAt(target, Math.max(course.arrivalAt, notBefore)) };
  };

  it('aims at where the target will be', () => {
    const target = leg(10, 0, 10, 50, 0, 10 * HOUR_MS); // 5 tiles per hour
    const { course, there } = meet(target);
    expect(course.destination.y).toBeGreaterThan(5);
    expect(distanceBetween(course.destination, there)).toBeLessThan(0.001);
  });

  it('goes to the destination of a target it cannot catch', () => {
    const { course } = meet(leg(10, 0, 60, 0, 0, 2 * HOUR_MS)); // 25 tiles per hour
    expect(course.destination).toEqual({ x: 60, y: 0 });
  });

  it('walks up to a target that stands still', () => {
    expect(meet(standingAt({ x: 3, y: 4 }, 0)).course.arrivalAt).toBe(HOUR_MS / 2);
  });

  it('waits ahead of a target that cannot be engaged yet', () => {
    const target = leg(1, 0, 31, 0, 0, 6 * HOUR_MS);
    const { course, there } = meet(target, HOUR_MS);
    expect(course.arrivalAt).toBeLessThan(HOUR_MS);
    expect(there).toEqual(course.destination);
  });
});
