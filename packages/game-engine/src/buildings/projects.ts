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

/** When the next project can start, given when the ones ordered before it end. */
export function nextProjectStart(ends: readonly number[], now: number, builders: number): number {
  const unfinished = ends.filter((end) => end > now).sort((a, b) => b - a);
  return unfinished[builders - 1] ?? now;
}

/**
 * New times for the projects still waiting at `now`, after one that they had
 * counted on is gone. Returns only those that change. They can only move
 * forward.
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
