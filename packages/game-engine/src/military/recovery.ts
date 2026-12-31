import { isWorking } from '../buildings/auras';
import { distanceBetween, type MapPoint } from './movement';
import {
  effectsOf,
  type BuildingState,
  type MilitaryState,
  type SimulationContext,
  type Units,
} from './simulation';

/** What buildings get back from battles close to them: the wounded, or scrap (spec 14.13). */

export interface Recovery {
  buildingId: string;
  /** Units that go into the building instead of being lost. */
  units: Units;
  /** Goods made of units that are lost. */
  goods: Record<string, number>;
  /** Nothing had come from this army in this battle before. */
  first: boolean;
}

/** Part of `total` in whole numbers. Counted over the whole battle, so that rounding loses nothing. */
const shareOf = (total: number, percent: number) => Math.floor((total * percent) / 100 + 1e-9);

/**
 * Whatever is recovered from the latest losses of an army. The nearest building
 * that wants them gets them. Units that come back are inside it from now on.
 */
export function recoverLosses(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: { location: MapPoint },
  ownerId: string,
  /** All that this army has lost in the battle, including the latest. */
  total: Readonly<Units>,
  latest: Readonly<Units>,
  at: number,
): Recovery[] {
  const recoveries: Recovery[] = [];
  for (const kind of ['soldiers', 'equipment'] as const) {
    const building = nearestFor(ctx, state, battle.location, ownerId, kind, at);
    const rule = building && ctx.registry.buildings.get(building.type)?.recovers;
    if (!rule) continue;
    const extra =
      kind === 'soldiers' ? effectsOf(ctx, state, building.ownerId, at).recoveryPercent : 0;
    const percent = Math.min(100, rule.percent + extra);
    const recovery: Recovery = { buildingId: building.id, units: {}, goods: {}, first: true };
    for (const [id, n] of Object.entries(latest)) {
      const unit = ctx.registry.units.get(id);
      // Nobody makes anything of a decoy.
      if (!unit || unit.appearsAs || unit.capturable !== (kind === 'equipment')) continue;
      const lost = total[id] ?? n;
      const before = shareOf(lost - n, percent);
      if (before > 0) recovery.first = false;
      const saved = shareOf(lost, percent) - before;
      if (saved <= 0) continue;
      if (!rule.gives) recovery.units[id] = saved;
      for (const [asset, each] of Object.entries(rule.gives ?? {})) {
        recovery.goods[asset] = (recovery.goods[asset] ?? 0) + saved * each;
      }
    }
    if (Object.keys({ ...recovery.units, ...recovery.goods }).length === 0) continue;
    for (const [id, n] of Object.entries(recovery.units)) {
      building.units = { ...building.units, [id]: (building.units[id] ?? 0) + n };
    }
    recoveries.push(recovery);
  }
  return recoveries;
}

function nearestFor(
  ctx: SimulationContext,
  state: MilitaryState,
  place: MapPoint,
  loserId: string,
  kind: 'soldiers' | 'equipment',
  at: number,
): BuildingState | null {
  let nearest: { building: BuildingState; distance: number } | null = null;
  for (const building of state.buildings.values()) {
    const definition = ctx.registry.buildings.get(building.type);
    const rule = definition?.recovers;
    if (!rule || rule.units !== kind || !isWorking(definition, building, at)) continue;
    if (rule.from === 'owner' && building.ownerId !== loserId) continue;
    const distance = distanceBetween(building.position, place);
    if (distance > rule.radius) continue;
    if (
      !nearest ||
      distance < nearest.distance ||
      (distance === nearest.distance && building.id < nearest.building.id)
    ) {
      nearest = { building, distance };
    }
  }
  return nearest?.building ?? null;
}
