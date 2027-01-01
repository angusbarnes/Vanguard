import { type DbExecutor } from '@vanguard/db';
import { countOf, freeSpace, type DefinitionRegistry } from '@vanguard/game-engine';
import { getBalancesByAccount } from '../assets/accounts';
import type { BuildingRecord } from '../buildings/records';
import { memoryOf } from '../world/memory';

/**
 * How much more fits into each of these warehouses and museums (spec 8.9, 8.12), by building id.
 * There is room kept for everything that is on its way there. Other buildings are left out.
 */
export async function loadFreeSpace(
  registry: DefinitionRegistry,
  db: DbExecutor,
  records: readonly BuildingRecord[],
): Promise<Map<string, number>> {
  const warehouses = records.flatMap((b) => {
    const { storage, exhibits } = registry.buildings.get(b.buildingType) ?? {};
    const capacity = (storage ?? exhibits)?.capacity;
    return capacity === undefined ? [] : [{ b, capacity }];
  });
  if (warehouses.length === 0) return new Map();
  const { convoys } = memoryOf(db);
  const coming = warehouses
    .flatMap(({ b }) => convoys.by('destination', b.id))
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
      const expected = coming
        .filter((c) => c.buildingId === b.id)
        .reduce((sum, c) => sum + held(c.accountId), 0);
      return [b.id, freeSpace(capacity, held(b.inventoryAccountId), expected)];
    }),
  );
}
