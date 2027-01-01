import {
  accrueProduction,
  recipesFor,
  splitContents,
  storageFullAt,
  workedUntil,
} from '@vanguard/game-engine';
import type { OwnedBuilding, PublicBuilding } from '@vanguard/shared';
import { buildingDefinition, definitions } from './definitions';

/** Until when a building has done its work: damage stops most of them. */
export const workedAt = (building: PublicBuilding, now: number): number =>
  workedUntil(
    buildingDefinition(building.buildingType),
    building.damagedAt === null ? null : Date.parse(building.damagedAt),
    now,
  );

/** Whether its work stands still until it is repaired. Some buildings only house units. */
export function isStopped(building: PublicBuilding): boolean {
  const definition = buildingDefinition(building.buildingType);
  const works =
    definition &&
    (definition.production ||
      definition.research ||
      recipesFor(definitions, building.buildingType).length > 0);
  return !!works && workedAt(building, Infinity) < Infinity;
}

/** What is left of a building, from 0 to 1. */
export const healthOf = (building: PublicBuilding): number =>
  building.health / (buildingDefinition(building.buildingType)?.health ?? building.health);

/** "60%". Never 100% for a damaged building, nor 0% for one that stands. */
export const formatHealth = (building: PublicBuilding): string =>
  `${Math.min(99, Math.max(1, Math.round(healthOf(building) * 100)))}%`;

/** How much a production building holds now, estimated with the server's own formula. */
export function estimateStored(building: OwnedBuilding, now: number): number {
  const p = building.production;
  if (!p?.lastProductionAt) return 0;
  const lastProductionAt = Date.parse(p.lastProductionAt);
  return (
    p.stored + accrueProduction({ ...p, lastProductionAt, now: workedAt(building, now) }).produced
  );
}

/**
 * The moment its storage is full and production stops; null if it has none that
 * fills up. A warehouse is full or not: nobody knows what will come. A building that is full already has been since always: for those the
 * server moves `lastProductionAt` to the moment it answered, which is in the
 * future for a browser whose clock is a little behind.
 */
export function fullAt(building: OwnedBuilding): number | null {
  const isStore = buildingDefinition(building.buildingType)?.storage !== undefined;
  if (isStore) return building.status === 'active' && building.freeSpace === 0 ? -Infinity : null;
  const p = building.production;
  if (!p?.lastProductionAt) return null;
  if (p.stored >= p.capacity) return -Infinity;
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
