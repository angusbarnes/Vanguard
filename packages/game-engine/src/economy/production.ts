import type { BuildingDefinition } from '@vanguard/shared';
import { boostAt, type Boost } from '../buildings/auras';
import type { DefinitionRegistry } from '../definitions/registry';
import { productionBonusAt, type CompletedResearch } from '../research/research';

/** Rates are handled as integer thousandths of a unit per hour, to avoid float drift. */
const MILLI_UNIT_HOURS = 3_600_000_000n;

export interface ProductionProfile {
  assetId: string;
  ratePerHour: number;
  capacity: number;
}

/** What decides which resource a building puts out. */
export interface ProductionSite {
  deposit: { resourceId: string; abundanceGradeId: string } | null;
  /** Chosen by the owner, for a building that works no deposit. */
  crop?: string | null;
}

/** What the owner of a building can have it produce. Empty if there is no choice. */
export function cropsOf({ placement, production }: BuildingDefinition): string[] {
  const crops = placement.deposit ? [] : Object.keys(production?.baseRatePerHour ?? {});
  return crops.length > 1 ? crops : [];
}

/**
 * The resource a building puts out: that of the deposit it works, or the one
 * its owner has chosen. Null if it produces nothing.
 */
export function producedResource(
  { placement, production }: BuildingDefinition,
  { deposit, crop }: ProductionSite,
): string | null {
  if (!production) return null;
  if (placement.deposit) return deposit?.resourceId ?? null;
  const possible = Object.keys(production.baseRatePerHour);
  return possible.find((id) => id === crop) ?? possible[0] ?? null;
}

/**
 * Rate and storage of a building (spec 7.2, 8.2): base rate x deposit
 * abundance x building efficiency. Without a deposit there is no abundance.
 */
export function productionProfile(
  registry: DefinitionRegistry,
  definition: BuildingDefinition,
  site: ProductionSite,
  efficiency = 1,
): ProductionProfile | null {
  const assetId = producedResource(definition, site);
  if (!definition.production || assetId === null) return null;
  const baseRate = definition.production.baseRatePerHour[assetId];
  const abundance = definition.placement.deposit
    ? registry.abundanceGrades.get(site.deposit?.abundanceGradeId ?? '')?.productionMultiplier
    : 1;
  if (baseRate === undefined || abundance === undefined) return null;
  const ratePerHour = Math.round(baseRate * abundance * efficiency * 1000) / 1000;
  return {
    assetId,
    ratePerHour,
    capacity: Math.round(ratePerHour * definition.production.storageHours),
  };
}

export interface AccrualInput {
  ratePerHour: number;
  capacity: number;
  /** Units in storage at `lastProductionAt`. */
  stored: number;
  /** Game time (ms) up to which production has been accounted for. */
  lastProductionAt: number;
  /** Current game time (ms). */
  now: number;
}

export interface Accrual {
  /** Whole units produced since `lastProductionAt`, limited by free storage. */
  produced: number;
  lastProductionAt: number;
}

/**
 * Production from elapsed game time (spec 8.5).
 *
 * Only whole units are produced. The unfinished unit is carried forward as
 * time: `lastProductionAt` advances by exactly the time the produced units
 * took, rounded up so that repeated calculation can never create extra output.
 * Once storage is full, further production is discarded, so the clock moves to
 * `now` and output restarts from the moment storage is emptied.
 */
export function accrueProduction(input: AccrualInput): Accrual {
  const { now, lastProductionAt } = input;
  const rate = BigInt(Math.round(input.ratePerHour * 1000));
  const elapsed = now - lastProductionAt;
  if (elapsed <= 0 || rate <= 0n) return { produced: 0, lastProductionAt };

  const units = (rate * BigInt(elapsed)) / MILLI_UNIT_HOURS;
  const space = BigInt(Math.max(0, input.capacity - input.stored));
  if (units >= space) return { produced: Number(space), lastProductionAt: now };

  const timeUsed = (units * MILLI_UNIT_HOURS + rate - 1n) / rate;
  return { produced: Number(units), lastProductionAt: lastProductionAt + Number(timeUsed) };
}

/** The first moment at which `accrueProduction` fills the storage; null if it never does. */
export function storageFullAt(input: Omit<AccrualInput, 'now'>): number | null {
  const rate = BigInt(Math.round(input.ratePerHour * 1000));
  if (rate <= 0n) return null;
  const space = BigInt(Math.max(0, input.capacity - input.stored));
  return input.lastProductionAt + Number((space * MILLI_UNIT_HOURS + rate - 1n) / rate);
}

/** The same day of the month, or the last one if that month is shorter. */
function addMonths(time: number, months: number): number {
  const from = new Date(time);
  const to = new Date(time);
  to.setUTCDate(1);
  to.setUTCMonth(to.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
  to.setUTCDate(Math.min(from.getUTCDate(), lastDay));
  return to.getTime();
}

/** When a building has its next seasonal harvest after `now` (spec 8.7); null if it never does. */
export function nextHarvest(
  { production }: BuildingDefinition,
  builtAt: number,
  now: number,
): number | null {
  const every = production?.seasonal?.everyMonths;
  if (!every) return null;
  let n = 1;
  while (addMonths(builtAt, n * every) <= now) n++;
  return addMonths(builtAt, n * every);
}

/** The seasonal harvests after `from`, up to and including `until`. */
function harvestBetween(
  definition: BuildingDefinition,
  builtAt: number,
  from: number,
  until: number,
): Record<string, number> {
  let harvests = 0;
  let next = nextHarvest(definition, builtAt, from);
  while (next !== null && next <= until) {
    harvests++;
    next = nextHarvest(definition, builtAt, next);
  }
  const yields = harvests > 0 ? (definition.production?.seasonal?.yields ?? {}) : {};
  return Object.fromEntries(Object.entries(yields).map(([id, n]) => [id, n * harvests]));
}

export interface ProductionState extends Accrual {
  /** Everything new since the last time, seasonal harvests included. */
  made: Record<string, number>;
  /** Rate and capacity that apply at `now`. */
  profile: ProductionProfile;
}

/**
 * A building's production up to `now`, allowing for research its owner
 * completed along the way, and for auras of other buildings (spec 8.5, 7.6).
 *
 * Time is split at each completion, and wherever an aura begins or ends. Every period is calculated at the rate
 * that applied during it. Completing research therefore changes no buildings:
 * whenever one is next looked at, the old rate still counts for the time
 * before. An unfinished unit carries over a change as time, so a change of
 * rate can shift the total by less than one unit.
 *
 * Seasonal harvests come on top, whether or not there is storage left. They are
 * counted up to the same `lastProductionAt`, so that each one counts once.
 */
export function produce(
  registry: DefinitionRegistry,
  definition: BuildingDefinition,
  site: ProductionSite,
  research: readonly CompletedResearch[],
  /** `builtAt` is when construction was completed; harvests are counted from there. */
  state: { stored: number; builtAt: number; lastProductionAt: number; now: number },
  boosts: readonly Boost[] = [],
): ProductionState | null {
  const assetId = producedResource(definition, site);
  const profileAt = (time: number) =>
    assetId === null
      ? null
      : productionProfile(
          registry,
          definition,
          site,
          1 +
            (productionBonusAt(registry, research, assetId, time) +
              boostAt(boosts, 'production', time)) /
              100,
        );
  const profile = profileAt(state.now);
  if (!profile || assetId === null) return null;

  const changes = [
    ...research.map((r) => r.completedAt),
    ...boosts.flatMap((b) => (b.until === null ? [b.from] : [b.from, b.until])),
  ]
    .filter((t) => t > state.lastProductionAt && t < state.now)
    .sort((a, b) => a - b);

  let { lastProductionAt } = state;
  let produced = 0;
  // A rate that starts at a change applies to the period after it.
  let from = lastProductionAt;
  for (const until of [...changes, state.now]) {
    const period = profileAt(from);
    if (period) {
      const accrual = accrueProduction({
        ratePerHour: period.ratePerHour,
        capacity: period.capacity,
        stored: state.stored + produced,
        lastProductionAt,
        now: until,
      });
      produced += accrual.produced;
      lastProductionAt = accrual.lastProductionAt;
    }
    from = until;
  }
  const harvest = harvestBetween(
    definition,
    state.builtAt,
    state.lastProductionAt,
    lastProductionAt,
  );
  const made = Object.fromEntries(
    Object.entries({ ...harvest, [assetId]: produced + (harvest[assetId] ?? 0) }).filter(
      ([, n]) => n > 0,
    ),
  );
  return { profile, produced, made, lastProductionAt };
}
