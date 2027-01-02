import { HOUR_MS } from '../clock/game-clock';
import {
  distanceBetween,
  legThrough,
  passingTimes,
  pointsOf,
  positionAt,
  type MapPoint,
  type MovementLeg,
} from './movement';

/**
 * When armies meet (spec 13.2). Everything moves at constant speed in straight
 * pieces (spec 12.8), so these moments have exact answers and nothing has to be
 * scanned.
 * Results are whole ms of game time.
 */

/** The rectangle that a leg never leaves. */
export interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const areaOf = (leg: MovementLeg): Area => {
  const points = pointsOf(leg);
  return {
    left: Math.min(...points.map((p) => p.x)),
    right: Math.max(...points.map((p) => p.x)),
    top: Math.min(...points.map((p) => p.y)),
    bottom: Math.max(...points.map((p) => p.y)),
  };
};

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
    ...[...passingTimes(a), ...passingTimes(b)].filter((t) => t > from).sort((x, y) => x - y),
  ];
  for (let i = 0; i < moments.length; i++) {
    const t0 = moments[i]!;
    const p0 = offset(a, b, t0);
    if (Math.hypot(p0.x, p0.y) <= radius) return Math.ceil(t0);
    const t1 = moments[i + 1];
    if (t1 === undefined) break;
    const p1 = offset(a, b, t1);
    const d = { x: p1.x - p0.x, y: p1.y - p0.y };
    const root = circleCrossings(p0, d, radius)?.[0];
    if (root !== undefined && root >= 0 && root <= 1) {
      return Math.ceil(Math.min(t1, t0 + root * (t1 - t0)));
    }
  }
  return null;
}

/** When a leg that starts inside a circle first leaves it; null if it never does. */
export function leavesCircleAt(leg: MovementLeg, centre: MapPoint, radius: number): number | null {
  const points = pointsOf(leg);
  const times = passingTimes(leg);
  // The first piece that ends outside is the one that starts inside and leaves.
  const out = points.findIndex((p, i) => i > 0 && distanceBetween(p, centre) > radius);
  if (out < 0) return null;
  const [from, to] = [points[out - 1]!, points[out]!];
  const p = { x: from.x - centre.x, y: from.y - centre.y };
  const d = { x: to.x - from.x, y: to.y - from.y };
  const root = circleCrossings(p, d, radius)?.[1] ?? 0;
  const progress = Math.min(1, Math.max(0, root));
  return Math.ceil(times[out - 1]! + progress * (times[out]! - times[out - 1]!));
}

/** A way as far as the first point of it that is within `radius` of a place: all of it if none is. */
export function cutWithin(
  points: readonly MapPoint[],
  centre: MapPoint,
  radius: number,
): MapPoint[] {
  if (distanceBetween(points[0]!, centre) <= radius) return [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1]!, points[i]!];
    const p = { x: from.x - centre.x, y: from.y - centre.y };
    const d = { x: to.x - from.x, y: to.y - from.y };
    const root = circleCrossings(p, d, radius)?.[0];
    if (root === undefined || root < 0 || root > 1) continue;
    return [...points.slice(0, i), { x: from.x + d.x * root, y: from.y + d.y * root }];
  }
  return [...points];
}

/** How often a way to a meeting is looked for again, as the meeting point moves. */
const ATTEMPTS = 8;

/**
 * The course on which an army meets a target soonest, but not before
 * `notBefore`: if it is there earlier, it waits. A target that cannot be
 * caught on the way is met at its destination. `way` gives the way over land;
 * without it the army goes straight.
 */
export function interceptLeg(
  start: MapPoint,
  speed: number,
  target: MovementLeg,
  now: number,
  notBefore: number,
  way: (from: MapPoint, to: MapPoint) => readonly MapPoint[] = (from, to) => [from, to],
): MovementLeg {
  // As the crow flies first, which no way over land can beat.
  let meet = meetingTime(start, speed / HOUR_MS, target, now, notBefore);
  for (let attempt = 1; ; attempt++) {
    const points = way(start, positionAt(target, meet));
    const leg = legThrough(points.length > 1 ? points : [start, start], now, speed);
    // There in time, or the target has no further to go.
    if (leg.arrivalAt <= Math.max(meet, notBefore) + 1000 || meet >= target.arrivalAt) return leg;
    // The way is longer than that: meet it where it has got to by then.
    meet = attempt < ATTEMPTS ? leg.arrivalAt : target.arrivalAt;
  }
}

function meetingTime(
  start: MapPoint,
  tilesPerMs: number,
  target: MovementLeg,
  now: number,
  notBefore: number,
): number {
  const t0 = Math.max(now, notBefore);
  /** How far the army is from where the target is then, and how far it can have got. */
  const gap = (time: number) => {
    const p = positionAt(target, time);
    return { q: { x: p.x - start.x, y: p.y - start.y }, headStart: tilesPerMs * (time - now) };
  };
  const first = gap(t0);
  if (Math.hypot(first.q.x, first.q.y) <= first.headStart) return t0;
  if (t0 >= target.arrivalAt) return t0;

  // One straight piece of the target's way after another.
  const moments = [t0, ...passingTimes(target).filter((t) => t > t0)];
  for (let i = 1; i < moments.length; i++) {
    const [from, to] = [moments[i - 1]!, moments[i]!];
    const { q, headStart } = gap(from);
    const end = positionAt(target, to);
    const begin = positionAt(target, from);
    const w = { x: (end.x - begin.x) / (to - from), y: (end.y - begin.y) / (to - from) };
    // The distance to the target and the distance the army can cover are equal.
    const roots = quadraticRoots(
      w.x * w.x + w.y * w.y - tilesPerMs * tilesPerMs,
      2 * (q.x * w.x + q.y * w.y - tilesPerMs * headStart),
      q.x * q.x + q.y * q.y - headStart * headStart,
    );
    const soonest = roots.find((r) => r > 0);
    // A hair more, so that rounding does not lose a meeting right at a turn.
    if (soonest !== undefined && soonest <= to - from + 1e-3) return Math.min(to, from + soonest);
  }
  return target.arrivalAt;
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
