import { splitContents } from '@vanguard/game-engine';
import type { AssetAmounts, OwnedBuilding, UnitSource } from '@vanguard/shared';
import { definitions } from './definitions';

/** What the trade forms need to know. The server decides what is possible. */

export const unitsIn = (building: OwnedBuilding): AssetAmounts =>
  splitContents(definitions, building.contents).units;

/** Finished buildings with units in them, which they can be taken out of. */
export const unitHolders = (own: readonly OwnedBuilding[]): OwnedBuilding[] =>
  own.filter((b) => b.status === 'active' && Object.values(unitsIn(b)).some((n) => n > 0));

export const garrisons = (own: readonly OwnedBuilding[]): OwnedBuilding[] =>
  own.filter((b) => b.status === 'active' && definitions.buildings.get(b.buildingType)?.garrison);

/** Whether the player has a building with this ability that works: finished and undamaged. */
const hasWorking = (own: readonly OwnedBuilding[], ability: 'trading' | 'market'): boolean =>
  own.some(
    (b) =>
      b.status === 'active' && !b.damagedAt && definitions.buildings.get(b.buildingType)?.[ability],
  );
export const hasTradingPost = (own: readonly OwnedBuilding[]) => hasWorking(own, 'trading');
export const hasBank = (own: readonly OwnedBuilding[]) => hasWorking(own, 'market');

/**
 * Where units come from: out of the building the player prefers, and then out of
 * the others in order, until there are enough.
 */
export function sourcesFor(
  wanted: Readonly<AssetAmounts>,
  holders: readonly OwnedBuilding[],
  firstId: string,
): UnitSource[] {
  const left = { ...wanted };
  const inOrder = [...holders].sort((a, b) => Number(b.id === firstId) - Number(a.id === firstId));
  return inOrder.flatMap((b) => {
    const units: Record<string, number> = {};
    for (const [id, held] of Object.entries(unitsIn(b))) {
      const taken = Math.min(held, left[id] ?? 0);
      if (taken <= 0) continue;
      units[id] = taken;
      left[id] = (left[id] ?? 0) - taken;
    }
    return Object.keys(units).length > 0 ? [{ buildingId: b.id, units }] : [];
  });
}

/** Whether the sources do not have everything that is asked for. */
export const missingUnits = (
  wanted: Readonly<AssetAmounts>,
  sources: readonly UnitSource[],
): boolean =>
  Object.entries(wanted).some(
    ([id, n]) => sources.reduce((sum, s) => sum + (s.units[id] ?? 0), 0) < n,
  );
