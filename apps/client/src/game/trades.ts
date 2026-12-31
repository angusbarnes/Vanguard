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

/** A first choice of where the units asked for could come from: in order, until there are enough. */
export function suggestSources(
  wanted: Readonly<AssetAmounts>,
  holders: readonly OwnedBuilding[],
): Record<string, Record<string, number>> {
  const left = { ...wanted };
  const chosen: Record<string, Record<string, number>> = {};
  for (const b of holders) {
    for (const [id, held] of Object.entries(unitsIn(b))) {
      const taken = Math.min(held, left[id] ?? 0);
      if (taken <= 0) continue;
      (chosen[b.id] ??= {})[id] = taken;
      left[id]! -= taken;
    }
  }
  return chosen;
}

/** Numbers as typed. Empty counts as none; anything that is not a whole number is invalid. */
export type Typed = Readonly<Record<string, string>>;

export function amountsOf(typed: Typed): { amounts: AssetAmounts; valid: boolean } {
  const amounts: Record<string, number> = {};
  let valid = true;
  for (const [id, text] of Object.entries(typed)) {
    if (text === '' || text === '0') continue;
    if (/^\d+$/.test(text)) amounts[id] = Number(text);
    else valid = false;
  }
  return { amounts, valid };
}

export function sourcesOf(typed: Readonly<Record<string, Typed>>): {
  sources: UnitSource[];
  total: AssetAmounts;
  valid: boolean;
} {
  const sources: UnitSource[] = [];
  const total: Record<string, number> = {};
  let valid = true;
  for (const [buildingId, texts] of Object.entries(typed)) {
    const read = amountsOf(texts);
    valid &&= read.valid;
    if (Object.keys(read.amounts).length === 0) continue;
    sources.push({ buildingId, units: read.amounts });
    for (const [id, n] of Object.entries(read.amounts)) total[id] = (total[id] ?? 0) + n;
  }
  return { sources, total, valid };
}
