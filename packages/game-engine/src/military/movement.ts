import { HOUR_MS } from '../clock/game-clock';
import type { DefinitionRegistry } from '../definitions/registry';
import type { CompletedResearch } from '../research/research';

/**
 * Army movement (spec 12.4, 12.5). Positions are in tiles, with decimals: the
 * centre of tile (3, 4) is (3.5, 4.5). Times are game time in ms.
 */

export interface MapPoint {
  x: number;
  y: number;
}

/**
 * One journey at a constant speed. It is straight unless it turns at points on
 * the way (spec 12.8). A standing army has a leg that takes no time.
 */
export interface MovementLeg {
  start: MapPoint;
  destination: MapPoint;
  departureAt: number;
  arrivalAt: number;
  /** Where it turns, in order. Left out when it goes straight. */
  via?: readonly MapPoint[];
}

export const tileCentre = (tile: MapPoint): MapPoint => ({ x: tile.x + 0.5, y: tile.y + 0.5 });

export const distanceBetween = (a: MapPoint, b: MapPoint): number =>
  Math.hypot(b.x - a.x, b.y - a.y);

export const standingAt = (point: MapPoint, now: number): MovementLeg => ({
  start: point,
  destination: point,
  departureAt: now,
  arrivalAt: now,
});

export const pointsOf = ({ start, via = [], destination }: MovementLeg): MapPoint[] => [
  start,
  ...via,
  destination,
];

export const pathLength = (points: readonly MapPoint[]): number =>
  points.reduce((sum, p, i) => (i === 0 ? 0 : sum + distanceBetween(points[i - 1]!, p)), 0);

/** A journey through points, at a speed in tiles per game hour. */
export function legThrough(
  points: readonly MapPoint[],
  departureAt: number,
  speed: number,
): MovementLeg {
  const via = points.slice(1, -1);
  return {
    start: points[0]!,
    destination: points[points.length - 1]!,
    departureAt,
    arrivalAt: departureAt + travelTime(pathLength(points), speed),
    ...(via.length > 0 && { via }),
  };
}

/** The moment at which each of its points is passed. */
export function passingTimes(leg: MovementLeg): number[] {
  const { departureAt, arrivalAt } = leg;
  if (!leg.via) return [departureAt, arrivalAt];
  const points = pointsOf(leg);
  const length = pathLength(points);
  let covered = 0;
  return points.map((p, i) => {
    if (i === 0) return departureAt;
    covered += distanceBetween(points[i - 1]!, p);
    return i === points.length - 1
      ? arrivalAt
      : departureAt + (arrivalAt - departureAt) * (covered / length);
  });
}

/** What is left of a journey: from where it has got to, through the turns that are ahead. */
export function wayAhead(leg: MovementLeg, now: number): MapPoint[] {
  const times = passingTimes(leg);
  const ahead = pointsOf(leg).filter((_, i) => i > 0 && times[i]! > now);
  return [positionAt(leg, now), ...ahead];
}

/** An army has arrived as soon as its arrival time passes, whether or not anyone noticed. */
export const isMoving = (leg: MovementLeg, now: number): boolean => leg.arrivalAt > now;

export function positionAt(leg: MovementLeg, now: number): MapPoint {
  if (now >= leg.arrivalAt) return leg.destination;
  if (now <= leg.departureAt) return leg.start;
  if (!leg.via) {
    return between(leg.start, leg.destination, now, leg.departureAt, leg.arrivalAt);
  }
  const points = pointsOf(leg);
  const times = passingTimes(leg);
  const next = times.findIndex((t) => t >= now);
  return between(points[next - 1]!, points[next]!, now, times[next - 1]!, times[next]!);
}

function between(a: MapPoint, b: MapPoint, now: number, from: number, to: number): MapPoint {
  const progress = to > from ? (now - from) / (to - from) : 1;
  return { x: a.x + (b.x - a.x) * progress, y: a.y + (b.y - a.y) * progress };
}

/**
 * Tiles per game hour (spec 12.5): the average mobility of the units, less for
 * larger armies, plus research completed by `time`. Zero for an empty army.
 */
export function armySpeed(
  registry: DefinitionRegistry,
  units: Readonly<Record<string, number>>,
  research: readonly CompletedResearch[],
  time: number,
  /** Without fuel, vehicles crawl. */
  outOfFuel = false,
): number {
  let count = 0;
  let mobility = 0;
  for (const [id, n] of Object.entries(units)) {
    const unit = registry.units.get(id);
    const slowed = outOfFuel && unit?.supply.uses.includes('fuel');
    count += n;
    mobility += n * (unit?.mobility ?? 0) * (slowed ? registry.config.supply.speedWithoutFuel : 1);
  }
  if (count === 0) return 0;

  let bonus = 0;
  for (const { researchId, completedAt } of research) {
    if (completedAt <= time) bonus += registry.research.get(researchId)?.armySpeedPercent ?? 0;
  }
  const { baseSpeed, sizeCoefficient } = registry.config.army;
  const sizeModifier = 1 / (1 + sizeCoefficient * Math.log(1 + count));
  return baseSpeed * (mobility / count) * sizeModifier * (1 + bonus / 100);
}

/** Travel time in whole ms, at a speed in tiles per game hour. */
export const travelTime = (distance: number, speed: number): number =>
  Math.ceil((distance / speed) * HOUR_MS);
