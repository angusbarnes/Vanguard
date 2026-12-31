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

/** One straight journey. A standing army has a leg that takes no time. */
export interface MovementLeg {
  start: MapPoint;
  destination: MapPoint;
  departureAt: number;
  arrivalAt: number;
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

/** An army has arrived as soon as its arrival time passes, whether or not anyone noticed. */
export const isMoving = (leg: MovementLeg, now: number): boolean => leg.arrivalAt > now;

export function positionAt(leg: MovementLeg, now: number): MapPoint {
  if (now >= leg.arrivalAt) return leg.destination;
  if (now <= leg.departureAt) return leg.start;
  const progress = (now - leg.departureAt) / (leg.arrivalAt - leg.departureAt);
  return {
    x: leg.start.x + (leg.destination.x - leg.start.x) * progress,
    y: leg.start.y + (leg.destination.y - leg.start.y) * progress,
  };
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
