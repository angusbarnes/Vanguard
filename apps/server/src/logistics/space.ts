import { count, inArray } from 'drizzle-orm';
import { assetInstances, type DbExecutor } from '@vanguard/db';
import { countOf, type DefinitionRegistry } from '@vanguard/game-engine';
import { getBalancesByAccount } from '../assets/accounts';
import type { BuildingRecord } from '../buildings/records';

/**
 * How much more fits into each of these warehouses (spec 8.9), by building id.
 * Buildings that are no warehouses are left out.
 */
export async function loadFreeSpace(
  registry: DefinitionRegistry,
  db: DbExecutor,
  records: readonly BuildingRecord[],
): Promise<Map<string, number>> {
  const warehouses = records.flatMap((b) => {
    const capacity = registry.buildings.get(b.buildingType)?.storage?.capacity;
    return capacity === undefined ? [] : [{ b, capacity }];
  });
  if (warehouses.length === 0) return new Map();
  const accountIds = warehouses.map(({ b }) => b.inventoryAccountId);
  const goods = await getBalancesByAccount(db, accountIds);
  const trophies = new Map(
    (
      await db
        .select({ accountId: assetInstances.accountId, n: count() })
        .from(assetInstances)
        .where(inArray(assetInstances.accountId, accountIds))
        .groupBy(assetInstances.accountId)
    ).map((row) => [row.accountId, row.n]),
  );
  return new Map(
    warehouses.map(({ b, capacity }) => {
      const inside =
        countOf(goods.get(b.inventoryAccountId) ?? {}) + (trophies.get(b.inventoryAccountId) ?? 0);
      return [b.id, Math.max(0, capacity - inside)];
    }),
  );
}
