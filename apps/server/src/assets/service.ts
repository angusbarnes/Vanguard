import { and, desc, eq, exists, inArray, isNotNull, lt, or } from 'drizzle-orm';
import {
  assetAccounts,
  assetInstances,
  assetJournalEntries,
  assetTransactions,
  buildings,
  players,
  type WorldRow,
} from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type {
  AccountResponse,
  AdjustAssetsRequest,
  AssetBalances,
  PlayerAssetsResponse,
  TransactionsResponse,
} from '@vanguard/shared';
import { AppError } from '../api/errors';
import { runInWorld } from '../battles/military';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { ensurePlayerAccount, getBalances, getSystemAccountId } from './accounts';
import { postTransaction } from './ledger';

/** Asset queries and administrative adjustments (spec 20.4, 22.2). */

export async function getPlayerAssets(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<PlayerAssetsResponse> {
  const accountId = await ensurePlayerAccount(ctx, world, playerId);
  const [balances, uniqueAssets] = await Promise.all([
    getBalances(ctx.db, accountId),
    ctx.db
      .select({
        instanceId: assetInstances.id,
        assetId: assetInstances.assetDefinitionId,
        properties: assetInstances.instanceProperties,
        // Set for trophies that are kept in a warehouse.
        buildingId: buildings.id,
      })
      .from(assetInstances)
      .leftJoin(
        buildings,
        and(
          eq(buildings.inventoryAccountId, assetInstances.accountId),
          eq(buildings.ownerPlayerId, playerId),
          eq(buildings.worldId, world.id),
        ),
      )
      .where(
        and(
          or(eq(assetInstances.accountId, accountId), isNotNull(buildings.id)),
          eq(assetInstances.status, 'active'),
        ),
      )
      .orderBy(assetInstances.createdAt),
  ]);
  return { accountId, balances, uniqueAssets };
}

/**
 * One account, if it is the player's own or belongs to a building they own.
 * Anything else is reported as not found, so account ids cannot be probed.
 */
export async function getAccount(
  ctx: GameContext,
  playerId: string,
  accountId: string,
): Promise<AccountResponse> {
  const [row] = await ctx.db
    .select({
      type: assetAccounts.accountType,
      accountOwner: assetAccounts.ownerPlayerId,
      buildingOwner: buildings.ownerPlayerId,
    })
    .from(assetAccounts)
    .leftJoin(buildings, eq(buildings.inventoryAccountId, assetAccounts.id))
    .where(eq(assetAccounts.id, accountId));
  if (!row || (row.accountOwner ?? row.buildingOwner) !== playerId) {
    throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'There is no such account.');
  }
  return { id: accountId, type: row.type, balances: await getBalances(ctx.db, accountId) };
}

/** Ledger history of the player's own account, newest first. */
export async function getTransactions(
  ctx: GameContext,
  accountId: string,
  page: { cursor?: number | undefined; limit: number },
): Promise<TransactionsResponse> {
  const rows = await ctx.db
    .select()
    .from(assetTransactions)
    .where(
      and(
        page.cursor ? lt(assetTransactions.id, page.cursor) : undefined,
        exists(
          ctx.db
            .select({ id: assetJournalEntries.id })
            .from(assetJournalEntries)
            .where(
              and(
                eq(assetJournalEntries.transactionId, assetTransactions.id),
                eq(assetJournalEntries.accountId, accountId),
              ),
            ),
        ),
      ),
    )
    .orderBy(desc(assetTransactions.id))
    .limit(page.limit + 1);
  const visible = rows.slice(0, page.limit);
  const last = visible.at(-1);
  if (!last) return { transactions: [], nextCursor: null };

  const entries = await ctx.db
    .select()
    .from(assetJournalEntries)
    .where(
      and(
        eq(assetJournalEntries.accountId, accountId),
        inArray(
          assetJournalEntries.transactionId,
          visible.map((t) => t.id),
        ),
      ),
    );
  const changes = new Map<number, Record<string, number>>();
  for (const e of entries) {
    const change = changes.get(e.transactionId) ?? {};
    change[e.assetDefinitionId] = (change[e.assetDefinitionId] ?? 0) + e.quantityDelta;
    changes.set(e.transactionId, change);
  }

  return {
    transactions: visible.map((t) => ({
      id: t.id,
      type: t.transactionType,
      description: t.description,
      gameTime: t.gameTime.toISOString(),
      changes: changes.get(t.id) ?? {},
    })),
    nextCursor: rows.length > page.limit ? last.id : null,
  };
}

/** Adds or removes fungible assets with a mandatory reason, through the ledger. */
export async function adjustPlayerAssets(
  ctx: GameContext,
  world: WorldRow,
  adminId: string,
  request: AdjustAssetsRequest,
): Promise<AssetBalances> {
  for (const assetId of Object.keys(request.assets)) {
    // Units are left out: they live in garrisons, not in the central inventory.
    if (!ctx.definitions.resources.has(assetId) && !ctx.definitions.items.has(assetId)) {
      throw new AppError(400, 'UNKNOWN_ASSET', `"${assetId}" is not a resource or item.`);
    }
  }
  const [player] = await ctx.db
    .select({ id: players.id })
    .from(players)
    .where(eq(players.id, request.playerId));
  if (!player) throw new AppError(404, 'PLAYER_NOT_FOUND', 'There is no such player.');
  const accountId = await ensurePlayerAccount(ctx, world, player.id);

  return runInWorld(ctx, world.id, async (tx, now) => {
    await postTransaction(tx, {
      worldId: world.id,
      type: 'ADMIN_ADJUSTMENT',
      actorPlayerId: adminId,
      reference: { type: 'player', id: player.id },
      description: request.reason,
      gameTime: now,
      entries: transferEntries(
        await getSystemAccountId(tx, world.id, 'admin'),
        accountId,
        request.assets,
      ),
    });
    const balances = await getBalances(tx, accountId);
    await publishToPlayer(tx, player.id, 'player.assets.changed', { balances });
    return balances;
  });
}
