import type { BuildingDefinition } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';
import { productionBonusAt, type CompletedResearch } from '../research/research';

/** Rates are handled as integer thousandths of a unit per hour, to avoid float drift. */
const MILLI_UNIT_HOURS = 3_600_000_000n;

export interface ProductionProfile {
  assetId: string;
  ratePerHour: number;
  capacity: number;
}

/**
 * The resource a building puts out: that of the deposit it works, or the one
 * it grows by itself. Null if it produces nothing.
 */
export function producedResource(
  definition: BuildingDefinition,
  deposit: { resourceId: string } | null,
): string | null {
  if (!definition.production) return null;
  if (definition.placement.deposit) return deposit?.resourceId ?? null;
  return Object.keys(definition.production.baseRatePerHour)[0] ?? null;
}

/**
 * Rate and storage of a building (spec 7.2, 8.2): base rate x deposit
 * abundance x building efficiency. Without a deposit there is no abundance.
 */
export function productionProfile(
  registry: DefinitionRegistry,
  definition: BuildingDefinition,
  deposit: { resourceId: string; abundanceGradeId: string } | null,
  efficiency = 1,
): ProductionProfile | null {
  const assetId = producedResource(definition, deposit);
  if (!definition.production || assetId === null) return null;
  const baseRate = definition.production.baseRatePerHour[assetId];
  const abundance = definition.placement.deposit
    ? registry.abundanceGrades.get(deposit?.abundanceGradeId ?? '')?.productionMultiplier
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

export interface ProductionState extends Accrual {
  /** Rate and capacity that apply at `now`. */
  profile: ProductionProfile;
}

/**
 * A building's production up to `now`, allowing for research its owner
 * completed along the way (spec 8.5).
 *
 * Time is split at each completion and every period is calculated at the rate
 * that applied during it. Completing research therefore changes no buildings:
 * whenever one is next looked at, the old rate still counts for the time
 * before. An unfinished unit carries over a change as time, so a change of
 * rate can shift the total by less than one unit.
 */
export function produce(
  registry: DefinitionRegistry,
  definition: BuildingDefinition,
  deposit: { resourceId: string; abundanceGradeId: string } | null,
  research: readonly CompletedResearch[],
  state: { stored: number; lastProductionAt: number; now: number },
): ProductionState | null {
  const assetId = producedResource(definition, deposit);
  const profileAt = (time: number) =>
    assetId === null
      ? null
      : productionProfile(
          registry,
          definition,
          deposit,
          1 + productionBonusAt(registry, research, assetId, time) / 100,
        );
  const profile = profileAt(state.now);
  if (!profile) return null;

  const changes = research
    .map((r) => r.completedAt)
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
  return { profile, produced, lastProductionAt };
}
