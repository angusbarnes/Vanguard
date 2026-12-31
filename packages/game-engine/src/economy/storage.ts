import type { DefinitionRegistry } from '../definitions/registry';
import { isWithinRadius } from '../buildings/range';

/**
 * Warehouses (spec 8.9): what fits into them, and which of them looks after a
 * building.
 */

type Amounts = Readonly<Record<string, number>>;

/** How many things there are in all. Every good counts as one, whatever it is. */
export const countOf = (amounts: Amounts): number =>
  Object.values(amounts).reduce((sum, n) => sum + n, 0);

/** The part of some goods that fits into the room there is, in the order they are listed. */
export function fitInto(amounts: Amounts, room: number): Record<string, number> {
  const fitting: Record<string, number> = {};
  let left = Math.max(0, room);
  for (const [id, n] of Object.entries(amounts)) {
    const part = Math.min(n, left);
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
