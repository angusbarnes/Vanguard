import type { AuraStat, BuildingDefinition } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';
import { isWithinRadius } from './range';

/**
 * Buildings that help others around them, and what they need to do so
 * (spec 7.6). An aura is an interval in time: it starts when its building is
 * finished, and ends when that is damaged or goes without its upkeep. So nothing
 * has to be written down when one begins or ends, just as with research.
 * Times are game time in ms.
 */

/** A moment from which something holds, and one from which it does not any more, if any. */
export interface TimeWindow {
  from: number;
  until: number | null;
}

/** What decides when a building does its work. */
export interface WorkingState {
  activeFrom: number;
  damagedAt: number | null;
  /** For buildings with an upkeep: the time that has been paid for without a gap. */
  supplied?: { from: number; until: number } | null;
}

/** When the special abilities of a building work; null if they do not at all. */
export function workingWindow(
  definition: BuildingDefinition,
  { activeFrom, damagedAt, supplied }: WorkingState,
): TimeWindow | null {
  const until = definition.worksWhileDamaged ? null : damagedAt;
  if (!definition.upkeep) return { from: activeFrom, until };
  if (!supplied) return null;
  return {
    from: Math.max(activeFrom, supplied.from),
    until: until === null ? supplied.until : Math.min(until, supplied.until),
  };
}

const holds = ({ from, until }: TimeWindow, at: number): boolean =>
  from <= at && (until === null || at < until);

/** Whether a building's special abilities work at a moment. */
export function isWorking(
  definition: BuildingDefinition,
  state: WorkingState,
  at: number,
): boolean {
  const window = workingWindow(definition, state);
  return window !== null && holds(window, at);
}

/** A building as far as auras are concerned. */
export interface AuraSite extends WorkingState {
  id: string;
  type: string;
  x: number;
  y: number;
}

/** What one building adds to another, and when. */
export interface Boost extends TimeWindow {
  stat: AuraStat;
  percent: number;
  /** The building it comes from. */
  sourceId: string;
  sourceType: string;
}

/** Whether a list such as `['factory', '#agriculture']` includes a type of building. */
export const includesBuilding = (
  registry: DefinitionRegistry,
  list: readonly string[] | undefined,
  type: string,
): boolean =>
  !list ||
  list.some(
    (entry) =>
      entry === type ||
      (entry.startsWith('#') && registry.tags.get(entry.slice(1))?.buildings.includes(type)),
  );

/** Everything that the other buildings of its owner do for a building, at any time. */
export function boostsFor(
  registry: DefinitionRegistry,
  target: Pick<AuraSite, 'id' | 'type' | 'x' | 'y'>,
  /** Buildings of the same owner. Those without auras do not matter. */
  others: readonly AuraSite[],
): Boost[] {
  return others.flatMap((source) => {
    const definition = registry.buildings.get(source.type);
    if (!definition?.auras || source.id === target.id) return [];
    const window = workingWindow(definition, source);
    if (!window) return [];
    return definition.auras
      .filter(
        ({ radius, on }) =>
          includesBuilding(registry, on, target.type) &&
          (radius === null || isWithinRadius(source, target, radius)),
      )
      .map(({ stat, percent }) => ({
        ...window,
        stat,
        percent,
        sourceId: source.id,
        sourceType: source.type,
      }));
  });
}

/** The boosts that count at a moment: the best of each type of building. */
export function activeBoosts(boosts: readonly Boost[], stat: AuraStat, at: number): Boost[] {
  const best = new Map<string, Boost>();
  for (const boost of boosts) {
    if (boost.stat !== stat || !holds(boost, at)) continue;
    const other = best.get(boost.sourceType);
    if (!other || boost.percent > other.percent) best.set(boost.sourceType, boost);
  }
  return [...best.values()];
}

/** How much is added to something at a moment, in percent. */
export const boostAt = (boosts: readonly Boost[], stat: AuraStat, at: number): number =>
  activeBoosts(boosts, stat, at).reduce((sum, b) => sum + b.percent, 0);
