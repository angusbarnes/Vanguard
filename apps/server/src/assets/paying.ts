import { and, eq } from 'drizzle-orm';
import { payingChoices, type DbExecutor, type Transaction } from '@vanguard/db';
import { memoryOf } from '../world/memory';
import { AUTOMATIC, MAIN_INVENTORY, type GoodsSource } from '@vanguard/shared';

/** What players have chosen to pay their orders from (spec 8.8, 9.8). */
export interface PayingChoice {
  /** Any account can pay, not only the one chosen last. */
  anyAccount: boolean;
  /** The store that goods come from; null for any. */
  goodsAccountId: string | null;
}

const isOf = (worldId: string, playerId: string) =>
  and(eq(payingChoices.worldId, worldId), eq(payingChoices.playerId, playerId));

export async function loadPayingChoice(
  db: DbExecutor,
  worldId: string,
  playerId: string,
): Promise<PayingChoice> {
  const [row] = await db.select().from(payingChoices).where(isOf(worldId, playerId));
  return { anyAccount: row?.anyAccount ?? false, goodsAccountId: row?.goodsAccountId ?? null };
}

export async function savePayingChoice(
  tx: Transaction,
  worldId: string,
  playerId: string,
  change: Partial<PayingChoice>,
): Promise<void> {
  await tx
    .insert(payingChoices)
    .values({ worldId, playerId, ...change })
    .onConflictDoUpdate({ target: [payingChoices.worldId, payingChoices.playerId], set: change });
}

/** Where goods come from, as the player sees it. A store that they have lost does not count. */
export async function getGoodsSource(
  db: DbExecutor,
  worldId: string,
  playerId: string,
  /** The main inventory. */
  playerAccountId: string,
): Promise<GoodsSource> {
  const { goodsAccountId } = await loadPayingChoice(db, worldId, playerId);
  if (!goodsAccountId) return AUTOMATIC;
  if (goodsAccountId === playerAccountId) return MAIN_INVENTORY;
  const store = memoryOf(db)
    .buildings.by('account', goodsAccountId)
    .find((b) => b.ownerPlayerId === playerId && b.status !== 'destroyed');
  return store?.id ?? AUTOMATIC;
}
