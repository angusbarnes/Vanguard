import { and, eq, isNull, notInArray, sql } from 'drizzle-orm';
import { assetDefinitions, type Database } from '@vanguard/db';
import { listAssetDefinitions, type DefinitionRegistry } from '@vanguard/game-engine';

/**
 * Copies the static asset definitions from code into the database (spec 9.2),
 * where ledger rows reference them. Definitions are never deleted: one that
 * disappears from code is marked retired. Runs at every process start.
 */
export async function syncAssetDefinitions(
  db: Database,
  registry: DefinitionRegistry,
): Promise<void> {
  const definitions = listAssetDefinitions(registry);
  await db.transaction(async (tx) => {
    await tx
      .insert(assetDefinitions)
      .values(definitions)
      .onConflictDoUpdate({
        target: assetDefinitions.id,
        set: {
          name: sql`excluded.name`,
          category: sql`excluded.category`,
          isTradeable: sql`excluded.is_tradeable`,
          isStackable: sql`excluded.is_stackable`,
          retiredAt: null,
        },
      });
    await tx
      .update(assetDefinitions)
      .set({ retiredAt: sql`now()` })
      .where(
        and(
          eq(assetDefinitions.source, 'static'),
          isNull(assetDefinitions.retiredAt),
          notInArray(
            assetDefinitions.id,
            definitions.map((d) => d.id),
          ),
        ),
      );
  });
}
