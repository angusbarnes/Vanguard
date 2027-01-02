import type { DefinitionRegistry } from '../definitions/registry';
import { isWithinRadius } from '../buildings/range';
import { addUnits, subtractUnits } from '../military/combat';

/**
 * Warehouses (spec 8.9): what fits into them, and which of them looks after a
 * building.
 */

type Amounts = Readonly<Record<string, number>>;

/** How many things there are in all. Every good counts as one, whatever it is. */
export const countOf = (amounts: Amounts): number =>
  Object.values(amounts).reduce((sum, n) => sum + n, 0);

/**
 * The part of some goods that fits into the room there is, in the order of their
 * ids. The order in which they are listed changes when the world is loaded again,
 * and what happens by itself must come out the same then (spec 4.4).
 */
export function fitInto(amounts: Amounts, room: number): Record<string, number> {
  const fitting: Record<string, number> = {};
  let left = Math.max(0, room);
  for (const id of Object.keys(amounts).sort()) {
    const part = Math.min(amounts[id] ?? 0, left);
    if (part <= 0) continue;
    fitting[id] = part;
    left -= part;
  }
  return fitting;
}

/** A building as far as warehouses are concerned. */
export interface StoreSite {
  id: string;
  buildingType: string;
  tileX: number;
  tileY: number;
}

export const isWarehouse = (registry: DefinitionRegistry, buildingType: string): boolean =>
  registry.buildings.get(buildingType)?.storage !== undefined;

/** Whether a warehouse is only for what its owner has taken from others. */
export const isKeep = (registry: DefinitionRegistry, buildingType: string): boolean =>
  registry.buildings.get(buildingType)?.storage?.lootOnly === true;

/** Whether a warehouse is there to get rid of what is in it (spec 8.16). */
export const isRecycler = (registry: DefinitionRegistry, buildingType: string): boolean =>
  registry.buildings.get(buildingType)?.recycles !== undefined;

/** What a warehouse can do by itself for the buildings around it. */
export type StoreService = 'collects' | 'supplies';

/** How far a type of warehouse does this, in tiles; null if it does not do it at all. */
export function serviceRadius(
  registry: DefinitionRegistry,
  buildingType: string,
  service: StoreService,
): number | null {
  const storage = registry.buildings.get(buildingType)?.storage;
  return (storage?.[service] && storage.radius) || null;
}

/** The warehouses that can do this for a tile, the nearest first. */
export function warehousesAround<T extends StoreSite>(
  registry: DefinitionRegistry,
  service: StoreService,
  warehouses: readonly T[],
  place: Pick<StoreSite, 'tileX' | 'tileY'>,
): T[] {
  const at = { x: place.tileX, y: place.tileY };
  const distance = (w: T) => Math.hypot(w.tileX - at.x, w.tileY - at.y);
  return warehouses
    .filter((w) => {
      const radius = serviceRadius(registry, w.buildingType, service);
      return radius !== null && isWithinRadius({ x: w.tileX, y: w.tileY }, at, radius);
    })
    .sort((a, b) => distance(a) - distance(b) || (a.id < b.id ? -1 : 1));
}

/** How much more a store takes. Room is kept for everything that is on its way there. */
export const freeSpace = (capacity: number, held: number, expected: number): number =>
  Math.max(0, capacity - held - expected);

/**
 * How much more a place takes: so many things of any kind, as in a warehouse, or
 * so many of each item, as in the main inventory (spec 8.13).
 */
export type Room =
  | {
      of: 'everything';
      free: number;
      /** What its owner wants to have of some items at most (spec 8.9). */
      limits?: Amounts;
      /** What is there already, or on its way. Needed with limits only. */
      taken?: Amounts;
    }
  | {
      of: 'each';
      limit: number;
      /** What is there already, or on its way. */
      taken: Amounts;
    };

/** The room in the main inventory. What is on its way there has its place. */
export const mainRoom = (registry: DefinitionRegistry, held: Amounts, expected: Amounts): Room => ({
  of: 'each',
  limit: registry.config.mainInventoryLimit,
  taken: addUnits(held, expected),
});

/** How much more there is room for of one item. */
export const roomFor = (room: Room, assetId: string): number =>
  Math.max(
    0,
    room.of === 'everything'
      ? Math.min(room.free, (room.limits?.[assetId] ?? Infinity) - (room.taken?.[assetId] ?? 0))
      : room.limit - (room.taken[assetId] ?? 0),
  );

/** The part of some goods that there is room for. */
export function fitting(goods: Amounts, room: Room): Record<string, number> {
  const allowed = Object.fromEntries(
    Object.entries(goods)
      .map(([id, n]): [string, number] => [id, Math.min(n, roomFor(room, id))])
      .filter(([, n]) => n > 0),
  );
  return room.of === 'everything' ? fitInto(allowed, room.free) : allowed;
}

/** The first item that there is not enough room for; null if everything fits. */
export function lacksRoomFor(goods: Amounts, room: Room): string | null {
  const part = fitting(goods, room);
  return Object.entries(goods).find(([id, n]) => (part[id] ?? 0) < n)?.[0] ?? null;
}

const filled = (room: Room, goods: Amounts): Room =>
  room.of === 'everything'
    ? { ...room, free: room.free - countOf(goods), taken: addUnits(room.taken ?? {}, goods) }
    : { ...room, taken: addUnits(room.taken, goods) };

/** Somewhere that goods can go. */
export interface Destination {
  accountId: string;
  /** Becomes less as things arrive. */
  room: Room;
}

export interface Distribution {
  parts: { to: string; goods: Record<string, number> }[];
  /** What fits nowhere. */
  left: Record<string, number>;
}

/** Puts goods into the first place as far as they fit, the rest into the next, and so on. */
export function distribute(goods: Amounts, destinations: readonly Destination[]): Distribution {
  const parts: Distribution['parts'] = [];
  let left: Record<string, number> = { ...goods };
  for (const destination of destinations) {
    const part = fitting(left, destination.room);
    if (countOf(part) === 0) continue;
    destination.room = filled(destination.room, part);
    left = subtractUnits(left, part);
    parts.push({ to: destination.accountId, goods: part });
  }
  return { parts, left };
}

/** How far from this type of building the main inventory can be reached; null if it is no capital. */
export const capitalRadius = (registry: DefinitionRegistry, buildingType: string): number | null =>
  registry.buildings.get(buildingType)?.effects?.inventoryRadius || null;

/** Whether the main inventory can be reached from a place through this capital (spec 8.9). */
export function capitalReaches(
  registry: DefinitionRegistry,
  capital: StoreSite,
  place: Pick<StoreSite, 'tileX' | 'tileY'>,
): boolean {
  const radius = capitalRadius(registry, capital.buildingType);
  return (
    radius !== null &&
    isWithinRadius(
      { x: capital.tileX, y: capital.tileY },
      { x: place.tileX, y: place.tileY },
      radius,
    )
  );
}
