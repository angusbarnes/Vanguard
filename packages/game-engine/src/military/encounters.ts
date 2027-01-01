import { HOUR_MS } from '../clock/game-clock';
import {
  distanceBetween,
  positionAt,
  travelTime,
  type MapPoint,
  type MovementLeg,
} from './movement';

/**
 * When armies meet (spec 13.2). Armies move in straight lines at constant
 * speed, so these moments have exact answers and nothing has to be scanned.
 * Results are whole ms of game time.
 */

/** The rectangle that a leg never leaves. */
export interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const areaOf = ({ start, destination }: MovementLeg): Area => ({
  left: Math.min(start.x, destination.x),
  right: Math.max(start.x, destination.x),
  top: Math.min(start.y, destination.y),
  bottom: Math.max(start.y, destination.y),
});

/**
 * Whether two legs may ever be within `radius` of each other. If not, they have no
 * contact. This is much quicker to find out than when they have, and with many
 * armies most are far apart. A little is added for rounding.
 */
export const comeNear = (a: Area, b: Area, radius: number): boolean => {
  const reach = radius + 0.001;
  return (
    a.left - b.right <= reach &&
    b.left - a.right <= reach &&
    a.top - b.bottom <= reach &&
    b.top - a.bottom <= reach
  );
};

/** The first moment from `from` at which two legs are within `radius` of each other, if any. */
export function firstContact(
  a: MovementLeg,
  b: MovementLeg,
  radius: number,
  from: number,
): number | null {
  // Between these moments neither army changes speed or direction.
  const moments = [
    from,
    ...[a.departureAt, a.arrivalAt, b.departureAt, b.arrivalAt]
      .filter((t) => t > from)
      .sort((x, y) => x - y),
  ];
  for (let i = 0; i < moments.length; i++) {
    const t0 = moments[i]!;
    const p0 = offset(a, b, t0);
    if (Math.hypot(p0.x, p0.y) <= radius) return t0;
    const t1 = moments[i + 1];
    if (t1 === undefined) break;
    const p1 = offset(a, b, t1);
    const d = { x: p1.x - p0.x, y: p1.y - p0.y };
    const root = circleCrossings(p0, d, radius)?.[0];
    if (root !== undefined && root >= 0 && root <= 1) {
      return Math.min(t1, Math.ceil(t0 + root * (t1 - t0)));
    }
  }
  return null;
}

/** When a leg that starts inside a circle leaves it; null if it ends inside. */
export function leavesCircleAt(leg: MovementLeg, centre: MapPoint, radius: number): number | null {
  if (distanceBetween(leg.destination, centre) <= radius) return null;
  const p = { x: leg.start.x - centre.x, y: leg.start.y - centre.y };
  const d = { x: leg.destination.x - leg.start.x, y: leg.destination.y - leg.start.y };
  const root = circleCrossings(p, d, radius)?.[1] ?? 0;
  const progress = Math.min(1, Math.max(0, root));
  return Math.ceil(leg.departureAt + progress * (leg.arrivalAt - leg.departureAt));
}

/**
 * The course on which an army meets a target soonest, but not before
 * `notBefore`: if it is there earlier, it waits. A target that cannot be
 * caught on the way is met at its destination.
 */
export function interceptLeg(
  start: MapPoint,
  speed: number,
  target: MovementLeg,
  now: number,
  notBefore: number,
): MovementLeg {
  const destination = positionAt(
    target,
    meetingTime(start, speed / HOUR_MS, target, now, notBefore),
  );
  return {
    start,
    destination,
    departureAt: now,
    arrivalAt: now + travelTime(distanceBetween(start, destination), speed),
  };
}

function meetingTime(
  start: MapPoint,
  tilesPerMs: number,
  target: MovementLeg,
  now: number,
  notBefore: number,
): number {
  const t0 = Math.max(now, notBefore);
  const p0 = positionAt(target, t0);
  const headStart = tilesPerMs * (t0 - now);
  const q = { x: p0.x - start.x, y: p0.y - start.y };
  if (Math.hypot(q.x, q.y) <= headStart) return t0;
  if (t0 >= target.arrivalAt) return t0;

  // The distance to the target and the distance the army can cover are equal.
  const remaining = target.arrivalAt - t0;
  const w = {
    x: (target.destination.x - p0.x) / remaining,
    y: (target.destination.y - p0.y) / remaining,
  };
  const roots = quadraticRoots(
    w.x * w.x + w.y * w.y - tilesPerMs * tilesPerMs,
    2 * (q.x * w.x + q.y * w.y - tilesPerMs * headStart),
    q.x * q.x + q.y * q.y - headStart * headStart,
  );
  const soonest = roots.find((r) => r > 0);
  return soonest === undefined ? target.arrivalAt : Math.min(target.arrivalAt, t0 + soonest);
}

function offset(a: MovementLeg, b: MovementLeg, time: number): MapPoint {
  const p = positionAt(a, time);
  const q = positionAt(b, time);
  return { x: q.x - p.x, y: q.y - p.y };
}

/** Where p + s·d crosses a circle around the origin: the values of s on the way in and out. */
function circleCrossings(p: MapPoint, d: MapPoint, radius: number): number[] | null {
  const roots = quadraticRoots(
    d.x * d.x + d.y * d.y,
    2 * (p.x * d.x + p.y * d.y),
    p.x * p.x + p.y * p.y - radius * radius,
  );
  return roots.length === 2 ? roots : null;
}

/** Real solutions of ax² + bx + c = 0, smallest first. */
function quadraticRoots(a: number, b: number, c: number): number[] {
  if (a === 0) return b === 0 ? [] : [-c / b];
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return [];
  const root = Math.sqrt(discriminant);
  return [(-b - root) / (2 * a), (-b + root) / (2 * a)].sort((x, y) => x - y);
}
