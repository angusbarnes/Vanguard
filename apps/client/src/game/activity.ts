import { recipesFor } from '@vanguard/game-engine';
import type { Army, OwnedBuilding, ResearchResponse } from '@vanguard/shared';
import { contentsNow, formatHealth, isStopped, totalOf } from './contents';
import { buildingDefinition, definitions, researchName, resourceName } from './definitions';
import { formatAmounts, formatDuration } from './format';
import { isWarehouse } from './stores';

/** What a building of the player is doing, for lists. */
export interface Activity {
  text: string;
  /** From 0 to 1, for something that runs or fills up. */
  progress?: number;
  /** It stands still, or wastes something. */
  attention: boolean;
  /** Goods that can be collected. */
  goods: number;
}

const part = (from: string, to: string, now: number) => {
  const start = Date.parse(from);
  const end = Date.parse(to);
  return Math.min(1, Math.max(0, (now - start) / Math.max(1, end - start)));
};

const left = (iso: string, now: number) => {
  const ms = Date.parse(iso) - now;
  return ms > 0 ? `${formatDuration(ms)} left` : 'finishing…';
};

/** Of a project, which may still have to wait for a builder. */
const project = (startedAt: string, completesAt: string, now: number) => {
  const wait = Date.parse(startedAt) - now;
  return wait > 0 ? `starts in ${formatDuration(wait)}` : left(completesAt, now);
};

export function activityOf(
  b: OwnedBuilding,
  research: ResearchResponse | null,
  now: number,
): Activity {
  // What is in a warehouse is where it should be.
  const goods = b.status === 'active' && !isWarehouse(b) ? totalOf(contentsNow(b, now).goods) : 0;
  return { goods, ...describe(b, research, now) };
}

function describe(
  b: OwnedBuilding,
  research: ResearchResponse | null,
  now: number,
): Omit<Activity, 'goods'> {
  if (b.status === 'under_construction') {
    const { constructionStartedAt: from, constructionCompletesAt: to } = b;
    return {
      text: `Building, ${project(from, to, now)}`,
      progress: part(from, to, now),
      attention: false,
    };
  }
  if (b.damagedAt) {
    const health = `Damaged (${formatHealth(b)})`;
    return b.repairStartedAt && b.repairCompletesAt
      ? {
          text: `Repairs, ${project(b.repairStartedAt, b.repairCompletesAt, now)}`,
          progress: part(b.repairStartedAt, b.repairCompletesAt, now),
          attention: false,
        }
      : { text: `${health}${isStopped(b) ? ', stopped' : ''}`, attention: true };
  }
  const { goods, units } = contentsNow(b, now);
  const p = b.production;
  if (p) {
    const stored = goods[p.assetId] ?? 0;
    const full = stored >= p.capacity;
    return {
      text: `${full ? 'Full: ' : ''}${stored} / ${p.capacity} ${resourceName(p.assetId).toLowerCase()}`,
      progress: stored / p.capacity,
      attention: full,
    };
  }
  const definition = buildingDefinition(b.buildingType);
  if (definition?.storage) {
    const { capacity } = definition.storage;
    const used = capacity - (b.freeSpace ?? capacity);
    return {
      text: `${used.toLocaleString()} / ${capacity.toLocaleString()} goods`,
      progress: used / capacity,
      attention: used >= capacity,
    };
  }
  if (definition?.research) {
    return research?.project
      ? { text: `Researching ${researchName(research.project.researchId)}`, attention: false }
      : { text: 'No research project', attention: true };
  }
  const makes = recipesFor(definitions, b.buildingType).length > 0;
  if (b.job) {
    const name = definitions.recipes.get(b.job.recipeId)?.name ?? b.job.recipeId;
    return {
      text: `${b.job.quantity} × ${name}, ${left(b.job.completesAt, now)}`,
      progress: part(b.job.startedAt, b.job.completesAt, now),
      attention: false,
    };
  }
  if (b.continuousRecipeId) {
    const recipe = definitions.recipes.get(b.continuousRecipeId);
    return { text: `Waiting for ${formatAmounts(recipe?.inputs ?? {})}`, attention: true };
  }
  if (definition?.housing) {
    return {
      text: `${b.population} / ${definition.housing.capacity} people`,
      progress: b.population / definition.housing.capacity,
      attention: false,
    };
  }
  const inside = { ...goods, ...units };
  const holds = totalOf(inside) > 0 ? `Holds ${totalOf(inside).toLocaleString()}` : '';
  // An empty barracks has nothing to do; that is a choice, not a problem.
  if (makes) return { text: holds ? `Idle. ${holds}` : 'Idle', attention: !definition?.garrison };
  return { text: holds || 'Working', attention: false };
}

/** Armies that are attacking a building right now. */
export const attackersOf = (armies: readonly Army[], buildingId: string) =>
  armies.filter((a) => a.attackingBuildingId === buildingId);

/** Buildings that need the player, the most urgent first. */
export function buildingsNeedingAttention(
  own: readonly OwnedBuilding[],
  armies: readonly Army[],
  research: ResearchResponse | null,
  now: number,
) {
  return own
    .map((building) => ({
      building,
      activity: activityOf(building, research, now),
      attacked: attackersOf(armies, building.id).length > 0,
    }))
    .filter((x) => x.attacked || x.activity.attention)
    .sort(
      (a, b) =>
        Number(b.attacked) - Number(a.attacked) ||
        Number(!!b.building.damagedAt) - Number(!!a.building.damagedAt),
    );
}
