import { assetAccounts, bankAccounts, type DbExecutor, type Transaction } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { AssetBalances } from '@vanguard/shared';
import { meetPlayer, memoryOf, remember } from '../world/memory';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { inTurn, readWorld } from '../world/queue';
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
  await remember(
    tx,
    assetAccounts,
    tx
      .insert(assetAccounts)
      .values(
        SYSTEM_ACCOUNT_KEYS.map((systemKey) => ({
          worldId,
          accountType: 'SYSTEM' as const,
          systemKey,
        })),
      )
      .onConflictDoNothing()
      .returning(),
  );
}

export async function getSystemAccountId(
  db: DbExecutor,
  worldId: string,
  key: SystemAccountKey,
): Promise<string> {
  const account = memoryOf(db)
    .accounts.by('system', key)
    .find((a) => a.worldId === worldId);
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
  const [account] = await remember(
    tx,
    assetAccounts,
    tx.insert(assetAccounts).values({ worldId, accountType }).returning(),
  );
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
  const [account] = await remember(
    tx,
    assetAccounts,
    tx.insert(assetAccounts).values({ worldId, accountType: 'BANK' }).returning(),
  );
  if (!account) throw new Error('Account insert returned no row');
  await remember(
    tx,
    bankAccounts,
    tx
      .insert(bankAccounts)
      .values({ accountId: account.id, worldId, playerId, bankBuildingId })
      .returning(),
  );
  return account.id;
}

/**
 * What the commodities market has in stock. Unlike a SYSTEM account it can run
 * out, so nobody can buy more than it has. It is opened when it is first needed.
 */
export async function marketAccountId(tx: Transaction, worldId: string): Promise<string> {
  return findMarketAccountId(tx, worldId) ?? createHolderAccount(tx, worldId, 'MARKET');
}

const findMarketAccountId = (db: DbExecutor, worldId: string): string | undefined =>
  memoryOf(db).accounts.by('market', worldId)[0]?.id;

/** What the market has. Nothing before it is opened. */
export async function getMarketStock(db: DbExecutor, worldId: string): Promise<AssetBalances> {
  const accountId = findMarketAccountId(db, worldId);
  return accountId === undefined ? {} : getBalances(db, accountId);
}

export async function findPlayerAccountId(
  db: DbExecutor,
  worldId: string,
  playerId: string,
): Promise<string | undefined> {
  return memoryOf(db)
    .accounts.by('player', playerId)
    .find((a) => a.worldId === worldId)?.id;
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
  const existing = await readWorld(ctx, () => findPlayerAccountId(ctx.db, world.id, playerId));
  if (existing) return existing;

  return inTurn(ctx, async (tx) => {
    await meetPlayer(tx, playerId);
    const [created] = await remember(
      tx,
      assetAccounts,
      tx
        .insert(assetAccounts)
        .values({ worldId: world.id, accountType: 'PLAYER', ownerPlayerId: playerId })
        .onConflictDoNothing()
        .returning(),
    );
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
  const { balances } = memoryOf(db);
  return new Map(
    accountIds.map((id) => [
      id,
      Object.fromEntries(
        balances.by('account', id).map((b) => [b.assetDefinitionId, b.quantity] as const),
      ),
    ]),
  );
}

export async function getBalances(db: DbExecutor, accountId: string): Promise<AssetBalances> {
  return (await getBalancesByAccount(db, [accountId])).get(accountId) ?? {};
}
