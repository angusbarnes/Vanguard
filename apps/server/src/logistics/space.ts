import { and, eq, inArray } from 'drizzle-orm';
import { assetInstances, convoys, type DbExecutor } from '@vanguard/db';
import { countOf, type DefinitionRegistry } from '@vanguard/game-engine';
import { getBalancesByAccount } from '../assets/accounts';
import type { BuildingRecord } from '../buildings/records';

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
  const coming = await db
    .select({ buildingId: convoys.toBuildingId, accountId: convoys.inventoryAccountId })
    .from(convoys)
    .where(
      and(
        inArray(
          convoys.toBuildingId,
          warehouses.map(({ b }) => b.id),
        ),
        eq(convoys.status, 'travelling'),
      ),
    );
  const accountIds = [
    ...warehouses.map(({ b }) => b.inventoryAccountId),
    ...coming.map((c) => c.accountId),
  ];
  const goods = await getBalancesByAccount(db, accountIds);
  const trophies = await db
    .select({ accountId: assetInstances.accountId })
    .from(assetInstances)
    .where(inArray(assetInstances.accountId, accountIds));
  const held = (accountId: string) =>
    countOf(goods.get(accountId) ?? {}) + trophies.filter((t) => t.accountId === accountId).length;
  return new Map(
    warehouses.map(({ b, capacity }) => {
      const expected = coming
        .filter((c) => c.buildingId === b.id)
        .reduce((sum, c) => sum + held(c.accountId), 0);
      return [b.id, Math.max(0, capacity - held(b.inventoryAccountId) - expected)];
    }),
  );
}
