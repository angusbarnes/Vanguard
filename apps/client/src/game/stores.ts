import {
  convoySpeed,
  distanceBetween,
  isKeep,
  isWithinRadius,
  mainRoom,
  roomFor,
  splitContents,
  tileCentre,
  travelTime,
  warehousesAround,
  type Room,
} from '@vanguard/game-engine';
import {
  AUTOMATIC,
  MAIN_INVENTORY,
  type AssetAmounts,
  type AssetBalances,
  type Convoy,
  type GoodsSource,
  type OwnedBuilding,
  type ResearchResponse,
} from '@vanguard/shared';
import { auraSiteOf } from './abilities';
import { buildingName, definitions } from './definitions';
import { effectsNow } from './military';

/** Where the player keeps goods: the main inventory, and every warehouse (spec 8.9). */
export interface Store {
  /** The warehouse; empty for the main inventory, which every capital gives access to. */
  id: string;
  name: string;
  goods: AssetAmounts;
  /** How much more it takes, with what is on its way there. */
  room: Room;
  /** Nobody can send anything there: it is for what was taken from others. */
  lootOnly: boolean;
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

export function storesOf(
  balances: AssetBalances,
  own: readonly OwnedBuilding[],
  /** The player's own. */
  convoys: readonly Convoy[],
): Store[] {
  const capitals = new Set(capitalsOf(own).map((b) => b.id));
  const coming = convoys.flatMap((c) =>
    c.toBuildingId !== null && capitals.has(c.toBuildingId) ? [c.goods ?? {}] : [],
  );
  return [
    {
      id: '',
      name: 'Main inventory',
      goods: balances,
      room: mainRoom(definitions, balances, sum(coming)),
      lootOnly: false,
    },
    ...warehousesOf(own).map((b) => ({
      id: b.id,
      name: placeName(b),
      goods: goodsIn(b),
      room: { of: 'everything' as const, free: b.freeSpace ?? 0 },
      lootOnly: isKeep(definitions, b.buildingType),
    })),
  ];
}

/** Where goods can be sent. */
export const takers = (stores: readonly Store[]): Store[] => stores.filter((s) => !s.lootOnly);

/** "Room for 1,200", or for one item in particular. */
export function describeRoom({ room, lootOnly }: Store, assetId?: string): string {
  if (lootOnly) return 'Only for loot';
  if (room.of === 'everything') return `Room for ${room.free.toLocaleString()}`;
  return assetId
    ? `Room for ${roomFor(room, assetId).toLocaleString()}`
    : `Up to ${room.limit.toLocaleString()} of each`;
}

/** Whether the main inventory takes no more of something, so that it stays or is lost. */
export const isFull = (stores: readonly Store[], assetId: string): boolean => {
  const main = stores.find((s) => s.id === '');
  return main !== undefined && roomFor(main.room, assetId) === 0;
};

/** All goods of the player that are in a store: the main inventory and every warehouse. */
export function everythingIn(
  balances: AssetBalances,
  own: readonly OwnedBuilding[],
): Record<string, number> {
  return sum([balances, ...warehousesOf(own).map(goodsIn)]);
}

/** What a store is called when it is chosen to pay. */
export const sourceOf = (store: Store): GoodsSource => store.id || MAIN_INVENTORY;

/** The store that orders are paid from; none if the game finds them, or it is gone. */
export const payingStore = (stores: readonly Store[], from: GoodsSource): Store | undefined =>
  from === AUTOMATIC ? undefined : stores.find((s) => sourceOf(s) === from);

/** What a building can use: the main inventory, and the warehouses around it that supply it. */
export function suppliesAt(
  balances: AssetBalances,
  own: readonly OwnedBuilding[],
  building: { x: number; y: number },
): Record<string, number> {
  const suppliers = warehousesOf(own)
    .filter((b) => b.autoSupply && b.damagedAt === null)
    .map((b) => ({ id: b.id, buildingType: b.buildingType, tileX: b.x, tileY: b.y, stock: b }));
  const near = warehousesAround(definitions, 'supplies', suppliers, {
    tileX: building.x,
    tileY: building.y,
  });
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
  const speed = convoySpeed(
    definitions,
    ownBuildings.map(auraSiteOf),
    [tileCentre(from), tileCentre(to)],
    effectsNow(research, now).convoySpeedPercent,
    now,
  );
  return travelTime(distanceBetween(from, to), speed);
}
