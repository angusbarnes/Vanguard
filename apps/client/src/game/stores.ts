import {
  convoySpeed,
  distanceBetween,
  isWithinRadius,
  researchEffects,
  splitContents,
  tileCentre,
  travelTime,
  warehousesAround,
} from '@vanguard/game-engine';
import type {
  AssetAmounts,
  AssetBalances,
  OwnedBuilding,
  ResearchResponse,
} from '@vanguard/shared';
import { auraSiteOf } from './abilities';
import { buildingName, definitions } from './definitions';

/** Where the player keeps goods: the main inventory, and every warehouse (spec 8.9). */
export interface Store {
  /** The warehouse; empty for the main inventory, which every capital gives access to. */
  id: string;
  name: string;
  goods: AssetAmounts;
  /** Null without a limit. */
  freeSpace: number | null;
}

export const placeName = (b: {
  buildingType: string;
  name: string | null;
  x: number;
  y: number;
}): string => `${b.name ?? buildingName(b.buildingType)} (${b.x}, ${b.y})`;

export const isWarehouse = (b: { buildingType: string }): boolean =>
  !!definitions.buildings.get(b.buildingType)?.storage;

/** Finished warehouses. */
export const warehousesOf = (own: readonly OwnedBuilding[]): OwnedBuilding[] =>
  own.filter((b) => b.status === 'active' && isWarehouse(b));

export const goodsIn = (b: OwnedBuilding): AssetAmounts =>
  splitContents(definitions, b.contents).goods;

export const storesOf = (balances: AssetBalances, own: readonly OwnedBuilding[]): Store[] => [
  { id: '', name: 'Main inventory', goods: balances, freeSpace: null },
  ...warehousesOf(own).map((b) => ({
    id: b.id,
    name: placeName(b),
    goods: goodsIn(b),
    freeSpace: b.freeSpace,
  })),
];

/** All goods of the player that are in a store: the main inventory and every warehouse. */
export function everythingIn(
  balances: AssetBalances,
  own: readonly OwnedBuilding[],
): Record<string, number> {
  return sum([balances, ...warehousesOf(own).map(goodsIn)]);
}

/** What a building can use: the main inventory, and the warehouses around it that supply it. */
export function suppliesAt(
  balances: AssetBalances,
  own: readonly OwnedBuilding[],
  building: { x: number; y: number },
): Record<string, number> {
  const suppliers = warehousesOf(own)
    .filter((b) => b.autoSupply && b.damagedAt === null)
    .map((b) => ({ id: b.id, buildingType: b.buildingType, tileX: b.x, tileY: b.y, stock: b }));
  const near = warehousesAround(definitions, suppliers, { tileX: building.x, tileY: building.y });
  return sum([balances, ...near.map((w) => goodsIn(w.stock))]);
}

function sum(all: readonly AssetAmounts[]): Record<string, number> {
  const total: Record<string, number> = {};
  for (const amounts of all) {
    for (const [id, n] of Object.entries(amounts)) total[id] = (total[id] ?? 0) + n;
  }
  return total;
}

/** Finished capitals, where the main inventory is. */
export const capitalsOf = (own: readonly OwnedBuilding[]): OwnedBuilding[] =>
  own.filter((b) => b.status === 'active' && definitions.buildings.get(b.buildingType)?.effects);

/** Whether goods can be carried between a capital and this place by hand. */
export const isServedBy = (capital: OwnedBuilding, place: { x: number; y: number }): boolean =>
  isWithinRadius(
    capital,
    place,
    definitions.buildings.get(capital.buildingType)?.effects?.collectionRadius ?? 0,
  );

/** How long a convoy takes from one own building to another if it leaves now, in game time (ms). */
export function convoyTime(
  {
    ownBuildings,
    research,
  }: { ownBuildings: readonly OwnedBuilding[]; research: ResearchResponse | null },
  from: OwnedBuilding,
  to: OwnedBuilding,
  now: number,
): number {
  const completed = (research?.completed ?? []).map((c) => ({
    researchId: c.researchId,
    completedAt: Date.parse(c.completedAt),
  }));
  const speed = convoySpeed(
    definitions,
    ownBuildings.map(auraSiteOf),
    [tileCentre(from), tileCentre(to)],
    researchEffects(definitions, completed, now).convoySpeedPercent,
    now,
  );
  return travelTime(distanceBetween(from, to), speed);
}
