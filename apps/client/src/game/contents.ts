import { accrueProduction, splitContents, storageFullAt } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { definitions } from './definitions';

/** How much a production building holds now, estimated with the server's own formula. */
export function estimateStored(building: OwnedBuilding, now: number): number {
  const p = building.production;
  if (!p?.lastProductionAt) return 0;
  const lastProductionAt = Date.parse(p.lastProductionAt);
  return p.stored + accrueProduction({ ...p, lastProductionAt, now }).produced;
}

/** The moment its storage is full and production stops; null if it does not produce. */
export function fullAt(building: OwnedBuilding): number | null {
  const p = building.production;
  if (!p?.lastProductionAt) return null;
  return storageFullAt({ ...p, lastProductionAt: Date.parse(p.lastProductionAt) });
}

/** Everything in a building now, split into goods to collect and units. */
export function contentsNow(building: OwnedBuilding, now: number) {
  const p = building.production;
  return splitContents(definitions, {
    ...building.contents,
    ...(p && { [p.assetId]: estimateStored(building, now) }),
  });
}

export const totalOf = (amounts: Readonly<Record<string, number>>) =>
  Object.values(amounts).reduce((sum, n) => sum + n, 0);
