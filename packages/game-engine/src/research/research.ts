import type { DefinitionRegistry } from '../definitions/registry';

/** Research rules (spec 11.1). Times are game time in ms. */

export interface CompletedResearch {
  researchId: string;
  completedAt: number;
}

/** A university as research sees it: when it started working, and how hard. */
export interface ResearchSource {
  activeFrom: number;
  pointsPerHour: number;
}

export interface ResearchProject {
  startedAt: number;
  /** Points needed to complete it. */
  points: number;
}

/** Points are compared as thousandths of a point x milliseconds per hour, in whole numbers. */
const POINT = 3_600_000_000n;

const rateOf = (source: ResearchSource) => BigInt(Math.round(source.pointsPerHour * 1000));
const contributesFrom = (project: ResearchProject, source: ResearchSource) =>
  Math.max(project.startedAt, source.activeFrom);

/**
 * Whole points earned by `now`. Each university contributes from the moment it
 * is active. Nothing is stored along the way: like production, progress is
 * worked out from elapsed time.
 */
export function researchPointsAt(
  project: ResearchProject,
  sources: readonly ResearchSource[],
  now: number,
): number {
  const earned = sources.reduce((sum, s) => {
    const elapsed = Math.max(0, now - contributesFrom(project, s));
    return sum + rateOf(s) * BigInt(elapsed);
  }, 0n);
  return Math.min(project.points, Number(earned / POINT));
}

/** The moment the project has all its points, or null if no university works on it. */
export function researchCompletesAt(
  project: ResearchProject,
  sources: readonly ResearchSource[],
): number | null {
  const arrivals = sources
    .map((s) => ({ from: contributesFrom(project, s), rate: rateOf(s) }))
    .filter((s) => s.rate > 0n)
    .sort((a, b) => a.from - b.from);

  let missing = BigInt(project.points) * POINT;
  let rate = 0n;
  for (const [i, arrival] of arrivals.entries()) {
    rate += arrival.rate;
    const completesAt = arrival.from + Number((missing + rate - 1n) / rate);
    const next = arrivals[i + 1]?.from;
    if (next === undefined || completesAt <= next) return completesAt;
    missing -= rate * BigInt(next - arrival.from);
  }
  return null;
}

/** Extra output of a resource, in percent, from research completed by `time`. */
export function productionBonusAt(
  registry: DefinitionRegistry,
  completed: readonly CompletedResearch[],
  resourceId: string,
  time: number,
): number {
  let percent = 0;
  for (const { researchId, completedAt } of completed) {
    const bonus = registry.research.get(researchId)?.productionBonus;
    if (bonus && completedAt <= time && bonus.resources.includes(resourceId)) {
      percent += bonus.percent;
    }
  }
  return percent;
}

/** Prerequisites the player has not completed yet. */
export function missingPrerequisites(
  registry: DefinitionRegistry,
  researchId: string,
  completed: ReadonlySet<string>,
): string[] {
  const prerequisites = registry.research.get(researchId)?.prerequisites ?? [];
  return prerequisites.filter((id) => !completed.has(id));
}
