import { and, eq, gt, inArray, ne } from 'drizzle-orm';
import {
  assetAccounts,
  assetBalances,
  bankAccounts,
  buildings,
  type DbExecutor,
  type Transaction,
} from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { AssetBalances } from '@vanguard/shared';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { inTurn } from '../world/queue';
import { postTransaction } from './ledger';

/**
 * SYSTEM accounts: where value enters and leaves the game.
 * - production: source of everything buildings produce, and of the income from capitals
 * - consumption: sink for the food that people eat
 * - construction: sink for construction and repair costs, source of new buildings
 * - manufacturing: sink for job inputs, source of what jobs make (goods and units)
 * - research: sink for research costs
 * - mint: source and sink of the money that the commodities market pays and takes, sink
 *   for the server tariff
 * - merchants: source of the goods that the commodities market gets from elsewhere
 * - battle: sink for units lost in battle and for destroyed buildings with what was lost
 *   in them, source of trophies
 * - grants: source of starting resources
 * - admin: counterpart of administrative adjustments
 */
export const SYSTEM_ACCOUNT_KEYS = [
  'production',
  'consumption',
  'construction',
  'manufacturing',
  'research',
  'mint',
  'merchants',
  'battle',
  'grants',
  'admin',
] as const;
export type SystemAccountKey = (typeof SYSTEM_ACCOUNT_KEYS)[number];

export async function createSystemAccounts(tx: Transaction, worldId: string): Promise<void> {
  await tx
    .insert(assetAccounts)
    .values(
      SYSTEM_ACCOUNT_KEYS.map((systemKey) => ({
        worldId,
        accountType: 'SYSTEM' as const,
        systemKey,
      })),
    )
    .onConflictDoNothing();
}

export async function getSystemAccountId(
  db: DbExecutor,
  worldId: string,
  key: SystemAccountKey,
): Promise<string> {
  const [account] = await db
    .select({ id: assetAccounts.id })
    .from(assetAccounts)
    .where(and(eq(assetAccounts.worldId, worldId), eq(assetAccounts.systemKey, key)));
  if (!account) throw new Error(`World ${worldId} has no "${key}" system account`);
  return account.id;
}

export const createBuildingAccount = (tx: Transaction, worldId: string) =>
  createHolderAccount(tx, worldId, 'BUILDING');

export const createArmyAccount = (tx: Transaction, worldId: string) =>
  createHolderAccount(tx, worldId, 'ARMY');

export const createEscrowAccount = (tx: Transaction, worldId: string) =>
  createHolderAccount(tx, worldId, 'ESCROW');

export const createConvoyAccount = (tx: Transaction, worldId: string) =>
  createHolderAccount(tx, worldId, 'CONVOY');

/** An account that belongs to whatever it was made for: a building, army, offer, convoy or market. */
async function createHolderAccount(
  tx: Transaction,
  worldId: string,
  accountType: 'BUILDING' | 'ARMY' | 'ESCROW' | 'CONVOY' | 'MARKET',
): Promise<string> {
  const [account] = await tx
    .insert(assetAccounts)
    .values({ worldId, accountType })
    .returning({ id: assetAccounts.id });
  if (!account) throw new Error('Account insert returned no row');
  return account.id;
}

/** Opens an account: the player's own, or one in a bank. */
export async function openBankAccount(
  tx: Transaction,
  worldId: string,
  playerId: string,
  bankBuildingId: string | null,
): Promise<string> {
  const [account] = await tx
    .insert(assetAccounts)
    .values({ worldId, accountType: 'BANK' })
    .returning({ id: assetAccounts.id });
  if (!account) throw new Error('Account insert returned no row');
  await tx
    .insert(bankAccounts)
    .values({ accountId: account.id, worldId, playerId, bankBuildingId });
  return account.id;
}

/**
 * What the commodities market has in stock. Unlike a SYSTEM account it can run
 * out, so nobody can buy more than it has. It is opened when it is first needed; the caller holds the world lock.
 */
export async function marketAccountId(tx: Transaction, worldId: string): Promise<string> {
  return (await findMarketAccountId(tx, worldId)) ?? createHolderAccount(tx, worldId, 'MARKET');
}

export async function findMarketAccountId(
  db: DbExecutor,
  worldId: string,
): Promise<string | undefined> {
  const [account] = await db
    .select({ id: assetAccounts.id })
    .from(assetAccounts)
    .where(and(eq(assetAccounts.worldId, worldId), eq(assetAccounts.accountType, 'MARKET')));
  return account?.id;
}

export async function findPlayerAccountId(
  db: DbExecutor,
  worldId: string,
  playerId: string,
): Promise<string | undefined> {
  const [account] = await db
    .select({ id: assetAccounts.id })
    .from(assetAccounts)
    .where(and(eq(assetAccounts.worldId, worldId), eq(assetAccounts.ownerPlayerId, playerId)));
  return account?.id;
}

/**
 * The player's central account in a world. The first call is the moment a
 * player joins the world: it opens the account, and the one for their money, and
 * pays the starting grant.
 *
 * Joining lazily, rather than at registration, covers accounts created before
 * the world was imported. The unique index on (world, player) guarantees that
 * only one of several simultaneous first requests pays the grant.
 */
export async function ensurePlayerAccount(
  ctx: GameContext,
  world: { id: string },
  playerId: string,
): Promise<string> {
  const existing = await findPlayerAccountId(ctx.db, world.id, playerId);
  if (existing) return existing;

  return inTurn(ctx, async (tx) => {
    const [created] = await tx
      .insert(assetAccounts)
      .values({ worldId: world.id, accountType: 'PLAYER', ownerPlayerId: playerId })
      .onConflictDoNothing()
      .returning({ id: assetAccounts.id });
    if (!created) {
      const winner = await findPlayerAccountId(tx, world.id, playerId);
      if (!winner) throw new Error('Player account was neither created nor found');
      return winner;
    }

    await openBankAccount(tx, world.id, playerId, null);
    await postTransaction(tx, {
      worldId: world.id,
      type: 'GRANT',
      actorPlayerId: null,
      reference: { type: 'player', id: playerId },
      description: 'Starting resources',
      gameTime: await getGameTime(ctx, tx, world.id),
      entries: transferEntries(
        await getSystemAccountId(tx, world.id, 'grants'),
        created.id,
        ctx.definitions.config.startingGrant,
      ),
    });
    return created.id;
  });
}

/** Non-zero balances of several accounts, keyed by account id. */
export async function getBalancesByAccount(
  db: DbExecutor,
  accountIds: readonly string[],
): Promise<Map<string, AssetBalances>> {
  const result = new Map<string, AssetBalances>(accountIds.map((id) => [id, {}]));
  if (accountIds.length === 0) return result;
  const rows = await db
    .select()
    .from(assetBalances)
    .where(and(inArray(assetBalances.accountId, [...accountIds]), gt(assetBalances.quantity, 0)));
  for (const row of rows) {
    const balances = result.get(row.accountId);
    if (balances) balances[row.assetDefinitionId] = row.quantity;
  }
  return result;
}

/**
 * Non-zero balances in all standing buildings of a world, keyed by account id.
 * Asking by world instead of by hundreds of ids matters: a request of more than
 * 16 KB takes 44 ms to reach PostgreSQL in Docker (spec 18.16).
 */
export async function getBuildingBalances(
  db: DbExecutor,
  worldId: string,
): Promise<Map<string, AssetBalances>> {
  const rows = await db
    .select({
      accountId: assetBalances.accountId,
      assetId: assetBalances.assetDefinitionId,
      quantity: assetBalances.quantity,
    })
    .from(assetBalances)
    .innerJoin(buildings, eq(buildings.inventoryAccountId, assetBalances.accountId))
    .where(
      and(
        eq(buildings.worldId, worldId),
        ne(buildings.status, 'destroyed'),
        gt(assetBalances.quantity, 0),
      ),
    );
  const result = new Map<string, AssetBalances>();
  for (const { accountId, assetId, quantity } of rows) {
    const balances = result.get(accountId) ?? {};
    balances[assetId] = quantity;
    result.set(accountId, balances);
  }
  return result;
}

export async function getBalances(db: DbExecutor, accountId: string): Promise<AssetBalances> {
  return (await getBalancesByAccount(db, [accountId])).get(accountId) ?? {};
}
