import { type DbExecutor } from '@vanguard/db';
import {
  addUnits,
  countOf,
  freeSpace,
  isWarehouse,
  mainRoom,
  type DefinitionRegistry,
  type Destination,
  type Room,
} from '@vanguard/game-engine';
import type { AssetBalances } from '@vanguard/shared';
import { findPlayerAccountId, getBalances, getBalancesByAccount } from '../assets/accounts';
import type { BuildingRecord } from '../buildings/records';
import { memoryOf } from '../world/memory';

/** How much more a warehouse or museum takes. */
type StoreRoom = Extract<Room, { of: 'everything' }>;

/**
 * How much more fits into each of these warehouses and museums (spec 8.9, 8.12), by building id.
 * There is room kept for everything that is on its way there. Other buildings are left out.
 */
export async function loadFreeSpace(
  registry: DefinitionRegistry,
  db: DbExecutor,
  records: readonly BuildingRecord[],
  /** A convoy that is there now, so that no room is kept for it any more. */
  arrivingId?: string,
): Promise<Map<string, number>> {
  const rooms = await loadStoreRooms(registry, db, records, arrivingId);
  return new Map([...rooms].map(([id, room]) => [id, room.free]));
}

/** The same, together with the limits that their owners have set for some items. */
export async function loadStoreRooms(
  registry: DefinitionRegistry,
  db: DbExecutor,
  records: readonly BuildingRecord[],
  arrivingId?: string,
): Promise<Map<string, StoreRoom>> {
  const warehouses = records.flatMap((b) => {
    const { storage, exhibits } = registry.buildings.get(b.buildingType) ?? {};
    const capacity = (storage ?? exhibits)?.capacity;
    return capacity === undefined ? [] : [{ b, capacity }];
  });
  if (warehouses.length === 0) return new Map();
  const { convoys } = memoryOf(db);
  const coming = warehouses
    .flatMap(({ b }) => convoys.by('destination', b.id))
    .filter((c) => c.id !== arrivingId)
    .map((c) => ({ buildingId: c.toBuildingId, accountId: c.inventoryAccountId }));
  const accountIds = [
    ...warehouses.map(({ b }) => b.inventoryAccountId),
    ...coming.map((c) => c.accountId),
  ];
  const goods = await getBalancesByAccount(db, accountIds);
  const { instances } = memoryOf(db);
  const held = (accountId: string) =>
    countOf(goods.get(accountId) ?? {}) + instances.by('account', accountId).length;
  return new Map(
    warehouses.map(({ b, capacity }) => {
      const accounts = coming.filter((c) => c.buildingId === b.id).map((c) => c.accountId);
      const expected = accounts.reduce((sum, id) => sum + held(id), 0);
      const free = freeSpace(capacity, held(b.inventoryAccountId), expected);
      if (Object.keys(b.itemLimits).length === 0) return [b.id, { of: 'everything', free }];
      const taken = [b.inventoryAccountId, ...accounts].reduce<AssetBalances>(
        (sum, id) => addUnits(sum, goods.get(id) ?? {}),
        {},
      );
      return [b.id, { of: 'everything', free, limits: b.itemLimits, taken }];
    }),
  );
}

/** How much more of each item fits into the main inventory of a player (spec 8.13). */
export async function loadMainRoom(
  registry: DefinitionRegistry,
  db: DbExecutor,
  { worldId, playerId }: { worldId: string; playerId: string },
  arrivingId?: string,
): Promise<Destination> {
  const accountId = await findPlayerAccountId(db, worldId, playerId);
  if (!accountId) throw new Error(`Player ${playerId} has no account`);
  const { convoys, buildings } = memoryOf(db);
  // Every capital stands for the main inventory.
  const coming = convoys.by('world', worldId).filter((c) => {
    const type = buildings.get(c.toBuildingId)?.buildingType;
    return (
      c.id !== arrivingId &&
      c.ownerPlayerId === playerId &&
      type !== undefined &&
      !isWarehouse(registry, type)
    );
  });
  const goods = await getBalancesByAccount(
    db,
    coming.map((c) => c.inventoryAccountId),
  );
  const expected = [...goods.values()].reduce<AssetBalances>(addUnits, {});
  return { accountId, room: mainRoom(registry, await getBalances(db, accountId), expected) };
}
