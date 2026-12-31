import { splitContents } from '@vanguard/game-engine';
import type { AssetAmounts, AssetBalances, OwnedBuilding } from '@vanguard/shared';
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
