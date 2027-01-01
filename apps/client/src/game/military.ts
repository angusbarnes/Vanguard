import {
  distanceBetween,
  researchEffects,
  SUPPLY_RESOURCES,
  tileCentre,
  type CompletedResearch,
  type MapPoint,
  type ResearchEffects,
} from '@vanguard/game-engine';
import type {
  Army,
  AssetBalances,
  Battle,
  BattleConditions,
  BombardmentTarget,
  PublicBuilding,
  ResearchResponse,
} from '@vanguard/shared';
import { armyPosition } from './armies';
import { armiesOf, isPresent, sideName, sideOf } from './battles';
import { definitions, terrainName } from './definitions';
import { describeBuilding } from './orders';

/** What the military parts of the client work out from the definitions. */

export const completedResearch = (research: ResearchResponse | null): CompletedResearch[] =>
  (research?.completed ?? []).map((c) => ({
    researchId: c.researchId,
    completedAt: Date.parse(c.completedAt),
  }));

export const effectsNow = (research: ResearchResponse | null, now: number): ResearchEffects =>
  researchEffects(definitions, completedResearch(research), now);

/** How far the guns of an army reach, in tiles; null if it has none. */
export function gunReach(units: AssetBalances, effects: ResearchEffects): number | null {
  const ranges = Object.keys(units).flatMap((id) => definitions.units.get(id)?.range ?? []);
  return ranges.length > 0 ? Math.min(...ranges) + effects.rangeBonus : null;
}

/** Whether a unit of the army burns fuel while the army has none. */
export const outOfFuel = (units: AssetBalances, army: Army): boolean =>
  army.supplies?.carried.fuel === 0 &&
  Object.keys(units).some((id) => definitions.units.get(id)?.supply.uses.includes('fuel'));

export interface BombardmentChoice {
  key: string;
  target: BombardmentTarget;
  label: string;
  /** Tiles from the army now. */
  distance: number;
}

/** How much farther than its guns reach an army offers to march to a target. */
export const SEARCH_BEYOND_REACH = 10;

/** What the guns of an army could be sent against, nearest first. */
export function bombardmentChoices(
  army: Army,
  reach: number,
  now: number,
  game: {
    armies: readonly Army[];
    battles: readonly Battle[];
    worldBuildings: readonly PublicBuilding[];
  },
): BombardmentChoice[] {
  const from = armyPosition(army, now);
  const playerId = army.ownerId;
  const choice = (target: BombardmentTarget, label: string, at: MapPoint): BombardmentChoice => ({
    key: `${target.kind}:${target.id}${target.kind === 'battle' ? `:${target.side}` : ''}`,
    target,
    label,
    distance: distanceBetween(from, at),
  });
  const buildings = game.worldBuildings
    .filter((b) => b.ownerId !== playerId)
    .map((b) =>
      choice({ kind: 'building', id: b.id }, describeBuilding(b, playerId), tileCentre(b)),
    );
  const armies = game.armies
    .filter((a) => a.ownerId !== playerId && !a.battleId)
    .map((a) =>
      choice({ kind: 'army', id: a.id }, `${a.name} (${a.ownerName})`, armyPosition(a, now)),
    );
  const battles = game.battles
    .filter((b) => !b.completedAt)
    .flatMap((b) =>
      ([1, 2] as const)
        .filter(
          (side) => sideOf(b, playerId) !== side && armiesOf(b, side).filter(isPresent).length > 0,
        )
        .map((side) =>
          choice(
            { kind: 'battle', id: b.id, side },
            `${sideName(b, side, playerId)} in ${b.name}`,
            b.location,
          ),
        ),
    );
  return [...battles, ...armies, ...buildings]
    .filter((c) => c.distance <= reach + SEARCH_BEYOND_REACH)
    .sort((a, b) => a.distance - b.distance);
}

/** "Hills · dug in · cover 15% · no ammunition", for a battle report. */
export function describeConditions(c: BattleConditions): string {
  const supply = SUPPLY_RESOURCES.flatMap((resource) => {
    const level = c.supply?.[resource] ?? 1;
    if (level >= 1) return [];
    return level <= 0 ? [`no ${resource}`] : [`${resource} ${Math.round(level * 100)}%`];
  });
  return [
    c.terrain && terrainName(c.terrain),
    c.dugIn && 'dug in',
    c.cover ? `cover ${c.cover}%` : null,
    c.capital ? `capital +${c.capital}%` : null,
    c.stance && c.stance !== 'standard' ? `${c.stance} stance` : null,
    ...supply,
  ]
    .filter(Boolean)
    .join(' · ');
}
