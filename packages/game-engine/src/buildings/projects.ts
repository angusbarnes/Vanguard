import type { BuildingDefinition } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';

/**
 * Building projects: construction and repairs (spec 7.4). A player has a few
 * builders, each busy with one project from start to end. Projects that find
 * nobody free wait their turn, in the order in which they were ordered.
 *
 * The turn of each project can be calculated on the day it is ordered, because
 * later ones never come before it. So a project always has a start and an end,
 * and one that waits is simply one that starts in the future. Times are game
 * time in ms.
 */
export interface Project {
  startsAt: number;
  completesAt: number;
}

/** What decides whether a building houses its builders now. Times are game time in ms. */
export interface BuilderHouse {
  type: string;
  activeFrom: number;
  /** Null while it is whole. */
  damagedAt: number | null;
  /** People living in it; 0 for buildings that nobody lives in. */
  population: number;
}

/** How many people a player houses. Those in damaged houses count too. */
export const populationOf = (buildings: readonly { population: number }[]): number =>
  buildings.reduce((sum, b) => sum + b.population, 0);

/**
 * How many builders a player has, given all of their standing buildings. Of the
 * buildings that need people, only as many work as there are people for.
 */
export function builderCount(
  registry: DefinitionRegistry,
  buildings: readonly BuilderHouse[],
  now: number,
): number {
  const working = new Map<string, number>();
  for (const b of buildings) {
    const definition = registry.buildings.get(b.type);
    const works = b.activeFrom <= now && (b.damagedAt === null || definition?.worksWhileDamaged);
    if (works && definition?.housesBuilders) working.set(b.type, (working.get(b.type) ?? 0) + 1);
  }
  const people = populationOf(buildings);
  return [...working].reduce((sum, [type, count]) => {
    const definition = registry.buildings.get(type);
    const manned = definition?.peopleRequired
      ? Math.min(count, Math.floor(people / definition.peopleRequired))
      : count;
    return sum + manned * (definition?.housesBuilders ?? 0);
  }, registry.config.construction.baseBuilders);
}

/** When the next project can start, given when the ones ordered before it end. */
export function nextProjectStart(ends: readonly number[], now: number, builders: number): number {
  const unfinished = ends.filter((end) => end > now).sort((a, b) => b - a);
  return unfinished[builders - 1] ?? now;
}

/**
 * New times for the projects still waiting at `now`, after a project that they had
 * counted on is gone or the number of builders has changed. Returns only those
 * that change. What is in progress goes on, even with more projects than builders.
 */
export function rescheduleProjects<T extends Project>(
  projects: readonly T[],
  now: number,
  builders: number,
): T[] {
  const ends = projects.filter((p) => p.startsAt <= now).map((p) => p.completesAt);
  const waiting = projects
    .filter((p) => p.startsAt > now)
    .sort((a, b) => a.startsAt - b.startsAt || a.completesAt - b.completesAt);
  const moved: T[] = [];
  for (const p of waiting) {
    const startsAt = nextProjectStart(ends, now, builders);
    const completesAt = startsAt + p.completesAt - p.startsAt;
    ends.push(completesAt);
    if (startsAt !== p.startsAt) moved.push({ ...p, startsAt, completesAt });
  }
  return moved;
}

/** When a building is or was worked on, in game time (ms). */
export interface WorkTimes {
  construction: Project | null;
  repair: Project | null;
}

/** The projects of a building that are at work or waiting at a moment. */
export const projectsAt = (
  { construction, repair }: WorkTimes,
  at: number,
): (Project & { kind: keyof WorkTimes })[] => [
  ...(construction && construction.completesAt > at
    ? [{ ...construction, kind: 'construction' as const }]
    : []),
  ...(repair && repair.completesAt > at ? [{ ...repair, kind: 'repair' as const }] : []),
];

/**
 * Whether the next building of a type costs a player nothing (spec 7.3): the first
 * one, and for some types also the one that follows when the last was destroyed.
 */
export function isFreeBuilding(
  { construction }: BuildingDefinition,
  /** How many the player has had for free. */
  founded: number,
  /** All of this type that the player has or had. */
  own: readonly { destroyed: boolean }[],
): boolean {
  if (!construction.freeFirst) return false;
  if (founded === 0) return true;
  // Each one lost earns at most one, and only for those who have none left.
  return !!construction.freeAfterLoss && own.every((b) => b.destroyed) && founded <= own.length;
}
