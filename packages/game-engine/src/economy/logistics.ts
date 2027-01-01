import { isWithinRadius } from '../buildings/range';
import type { DefinitionRegistry } from '../definitions/registry';
import { recipesFor, yieldsGoods } from './recipes';
import {
  countOf,
  fitting,
  isKeep,
  isRecycler,
  isWarehouse,
  type Room,
  type StoreSite,
} from './storage';

/** What players set up so that goods move by themselves (spec 8.14, 8.15). */

/** What a building can use one particular store for. */
export type StoreLink = 'deliver' | 'draw';

/** Whether a type of building makes goods that it could deliver, or uses any that it could draw. */
export function canLink(
  registry: DefinitionRegistry,
  buildingType: string,
  link: StoreLink,
): boolean {
  const definition = registry.buildings.get(buildingType);
  if (!definition || definition.storage) return false;
  return link === 'deliver'
    ? yieldsGoods(registry, definition)
    : recipesFor(registry, buildingType).length > 0 ||
        definition.upkeep !== undefined ||
        definition.housing !== undefined ||
        (definition.guns?.shells ?? 0) > 0;
}

export type LinkRefusal = 'NOT_A_WAREHOUSE' | 'LOOT_ONLY' | 'TO_BE_DESTROYED' | 'STORE_TOO_FAR';

/** Why a building cannot use a store in this way; null if it can. */
export function linkRefusal(
  registry: DefinitionRegistry,
  building: Pick<StoreSite, 'tileX' | 'tileY'>,
  store: StoreSite,
  link: StoreLink,
): LinkRefusal | null {
  if (!isWarehouse(registry, store.buildingType)) return 'NOT_A_WAREHOUSE';
  if (link === 'deliver' && isKeep(registry, store.buildingType)) return 'LOOT_ONLY';
  if (link === 'draw' && isRecycler(registry, store.buildingType)) return 'TO_BE_DESTROYED';
  const at = (b: Pick<StoreSite, 'tileX' | 'tileY'>) => ({ x: b.tileX, y: b.tileY });
  return isWithinRadius(at(store), at(building), registry.config.storeLinkRange)
    ? null
    : 'STORE_TOO_FAR';
}

/** Whether convoys on a schedule can leave from a type of building, or arrive there. */
export function canSchedule(
  registry: DefinitionRegistry,
  buildingType: string,
  end: 'from' | 'to',
): boolean {
  const storage = registry.buildings.get(buildingType)?.storage;
  return (
    storage !== undefined &&
    storage.capacity >= registry.config.convoy.scheduleMinCapacity &&
    !(end === 'to' && storage.lootOnly)
  );
}

/** By item: how much goes with each convoy, and how much always stays behind. */
export type ScheduledGoods = Readonly<Record<string, { amount: number; keep: number }>>;

/**
 * What a convoy on a schedule takes along: as much as it may, as far as it is
 * there and fits at the other end. If that is nothing, the reason.
 */
export function scheduledLoad(
  goods: ScheduledGoods,
  held: Readonly<Record<string, number>>,
  room: Room,
): { load: Record<string, number> } | { reason: 'nothing' | 'no_room' } {
  const available = Object.fromEntries(
    Object.entries(goods)
      .map(([id, { amount, keep }]) => [id, Math.min(amount, (held[id] ?? 0) - keep)] as const)
      .filter(([, n]) => n > 0),
  );
  if (countOf(available) === 0) return { reason: 'nothing' };
  const load = fitting(available, room);
  return countOf(load) === 0 ? { reason: 'no_room' } : { load };
}
