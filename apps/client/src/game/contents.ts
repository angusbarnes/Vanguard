import { accrueProduction, splitContents, storageFullAt, workedUntil } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { buildingDefinition, definitions } from './definitions';

/** Until when a building has done its work: damage stops most of them. */
export const workedAt = (building: OwnedBuilding, now: number): number =>
  workedUntil(
    buildingDefinition(building.buildingType),
    building.damagedAt === null ? null : Date.parse(building.damagedAt),
    now,
  );

/** Whether it stands still until it is repaired. */
export const isStopped = (building: OwnedBuilding): boolean =>
  workedAt(building, Infinity) < Infinity;

/** How much a production building holds now, estimated with the server's own formula. */
export function estimateStored(building: OwnedBuilding, now: number): number {
  const p = building.production;
  if (!p?.lastProductionAt) return 0;
  const lastProductionAt = Date.parse(p.lastProductionAt);
  return (
    p.stored + accrueProduction({ ...p, lastProductionAt, now: workedAt(building, now) }).produced
  );
}

/** The moment its storage is full and production stops; null if it does not produce. */
export function fullAt(building: OwnedBuilding): number | null {
  const p = building.production;
  if (!p?.lastProductionAt) return null;
  const full = storageFullAt({ ...p, lastProductionAt: Date.parse(p.lastProductionAt) });
  return full !== null && full <= workedAt(building, full) ? full : null;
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
