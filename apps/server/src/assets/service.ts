import { and, desc, eq, exists, gt, inArray, lt, ne, or, sql } from 'drizzle-orm';
import {
  assetAccounts,
  assetJournalEntries,
  assetTransactions,
  bankAccounts,
  buildings,
  goodsFlows,
  goodsMovements,
  players,
  type WorldRow,
} from '@vanguard/db';
import { collectMoney, isMoney, transferEntries } from '@vanguard/game-engine';
import type {
  AccountResponse,
  AdjustAssetsRequest,
  AssetBalances,
  GoodsTotalsResponse,
  PlayerAssetsResponse,
  TransactionsResponse,
} from '@vanguard/shared';
import { AppError } from '../api/errors';
import { deposit, loadVaults } from '../bank/accounts';
import { runInWorld } from '../world/commands';
import type { GameContext } from '../context';
import { loadBuildings } from '../buildings/records';
import { loadTrophiesIn } from '../logistics/convoy-records';
import { readWorld } from '../world/queue';
import { publishToPlayer } from '../realtime/publish';
import { ensurePlayerAccount, getBalances, getSystemAccountId } from './accounts';
import { postTransaction } from './ledger';
import { getGoodsSource } from './paying';

/** Asset queries and administrative adjustments (spec 20.4, 22.2). */

export async function getPlayerAssets(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<PlayerAssetsResponse> {
  const accountId = await ensurePlayerAccount(ctx, world, playerId);
  return readWorld(ctx, async () => {
    const stores = new Map(
      (await loadBuildings(ctx.db, { worldId: world.id, ownerPlayerId: playerId })).map((b) => [
        b.inventoryAccountId,
        b.id,
      ]),
    );
    const held = await loadTrophiesIn(ctx.db, [accountId, ...stores.keys()]);
    return {
      accountId,
      balances: await getBalances(ctx.db, accountId),
      uniqueAssets: held.map((i) => ({
        instanceId: i.id,
        assetId: i.assetDefinitionId,
        properties: i.instanceProperties,
        // Set for trophies that are kept in a warehouse.
        buildingId: stores.get(i.accountId) ?? null,
      })),
      goodsFrom: await getGoodsSource(ctx.db, world.id, playerId, accountId),
    };
  });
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
  const balances = await readWorld(ctx, () => getBalances(ctx.db, accountId));
  return { id: accountId, type: row.type, balances };
}

/** What happened to the player's main inventory and to all their money, newest first (spec 9.5). */
export async function getTransactions(
  ctx: GameContext,
  playerId: string,
  accountId: string,
  page: { cursor?: number | undefined; limit: number },
): Promise<TransactionsResponse> {
  // Closed ones as well: a raid on a bank stays part of the history.
  const money = await ctx.db
    .select({ id: bankAccounts.accountId })
    .from(bankAccounts)
    .where(eq(bankAccounts.playerId, playerId));
  const own = [accountId, ...money.map((a) => a.id)];
  const rows = await ctx.db
    .select()
    .from(assetTransactions)
    .where(
      and(
        page.cursor ? lt(assetTransactions.id, page.cursor) : undefined,
        // It comes every hour, and is in the totals.
        ne(assetTransactions.transactionType, 'INCOME'),
        or(
          exists(
            ctx.db
              .select({ id: assetJournalEntries.id })
              .from(assetJournalEntries)
              .where(
                and(
                  eq(assetJournalEntries.transactionId, assetTransactions.id),
                  inArray(assetJournalEntries.accountId, own),
                ),
              ),
          ),
          exists(
            ctx.db
              .select({ id: goodsMovements.transactionId })
              .from(goodsMovements)
              .where(
                and(
                  eq(goodsMovements.transactionId, assetTransactions.id),
                  eq(goodsMovements.playerId, playerId),
                ),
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

  const ids = visible.map((t) => t.id);
  const entries = await ctx.db
    .select()
    .from(assetJournalEntries)
    .where(
      and(
        inArray(assetJournalEntries.accountId, own),
        inArray(assetJournalEntries.transactionId, ids),
      ),
    );
  const goods = await ctx.db
    .select()
    .from(goodsMovements)
    .where(and(eq(goodsMovements.playerId, playerId), inArray(goodsMovements.transactionId, ids)));
  const changes = new Map(goods.map((m) => [m.transactionId, { ...m.changes }]));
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
      changes: Object.fromEntries(
        Object.entries(changes.get(t.id) ?? {}).filter(([, delta]) => delta !== 0),
      ),
    })),
    nextCursor: rows.length > page.limit ? last.id : null,
  };
}

/** Real days of totals that a player can see. */
const TOTAL_DAYS = 30;

/** What the player got and lost on each day, by what it was for (spec 9.5). Newest first. */
export async function getGoodsTotals(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<GoodsTotalsResponse> {
  const since = sql`(now() at time zone 'UTC')::date - ${TOTAL_DAYS}::int`;
  const goods = await ctx.db
    .select()
    .from(goodsFlows)
    .where(
      and(
        eq(goodsFlows.worldId, world.id),
        eq(goodsFlows.ownerId, playerId),
        gt(goodsFlows.day, since),
      ),
    );
  // Coins are in the journal. Between the player's own accounts they cancel out.
  const coins = await ctx.db.execute<typeof goodsFlows.$inferSelect>(sql`
    select day, type as "transactionType", asset as "assetDefinitionId",
      sum(greatest(delta, 0))::float8 as gained, sum(greatest(-delta, 0))::float8 as lost
    from (
      select to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD') as day,
        t.transaction_type as type, e.asset_definition_id as asset, sum(e.quantity_delta) as delta
      from bank_accounts k
      join asset_journal_entries e on e.account_id = k.account_id
      join asset_transactions t on t.id = e.transaction_id
      where k.world_id = ${world.id} and k.player_id = ${playerId}
        and (t.created_at at time zone 'UTC')::date > ${since}
      group by t.id, e.asset_definition_id
      having sum(e.quantity_delta) <> 0
    ) changes
    group by 1, 2, 3`);
  const rows = [...goods, ...coins].sort(
    (a, b) =>
      b.day.localeCompare(a.day) ||
      a.transactionType.localeCompare(b.transactionType) ||
      a.assetDefinitionId.localeCompare(b.assetDefinitionId),
  );
  return {
    days: [...Map.groupBy(rows, (r) => r.day)].map(([date, flows]) => ({
      date,
      flows: flows.map((f) => ({
        type: f.transactionType,
        assetId: f.assetDefinitionId,
        gained: f.gained,
        lost: f.lost,
      })),
    })),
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
    if (
      !ctx.definitions.resources.has(assetId) &&
      !ctx.definitions.items.has(assetId) &&
      !isMoney(ctx.definitions, assetId)
    ) {
      throw new AppError(400, 'UNKNOWN_ASSET', `"${assetId}" is not a resource, item or money.`);
    }
  }
  const [player] = await ctx.db
    .select({ id: players.id })
    .from(players)
    .where(eq(players.id, request.playerId));
  if (!player) throw new AppError(404, 'PLAYER_NOT_FOUND', 'There is no such player.');
  const accountId = await ensurePlayerAccount(ctx, world, player.id);

  const { [ctx.definitions.config.money.currency]: money = 0, ...goods } = request.assets;

  return runInWorld(ctx, world.id, async (tx, now) => {
    const admin = await getSystemAccountId(tx, world.id, 'admin');
    const vaults =
      money === 0 ? [] : await loadVaults(ctx.definitions, tx, world.id, player.id, now);
    if (vaults.reduce((sum, v) => sum + v.balance, 0) + money < 0) {
      throw new AppError(409, 'INSUFFICIENT_ASSETS', 'They do not have that many coins.');
    }
    const payment =
      money > 0
        ? deposit(ctx.definitions, vaults, money, admin, 'exceed')
        : [...collectMoney(-money, vaults)].flatMap(([from, n]) =>
            transferEntries(from, admin, { [ctx.definitions.config.money.currency]: n }),
          );
    await postTransaction(tx, {
      worldId: world.id,
      type: 'ADMIN_ADJUSTMENT',
      actorPlayerId: adminId,
      reference: { type: 'player', id: player.id },
      description: request.reason,
      gameTime: now,
      entries: [...transferEntries(admin, accountId, goods), ...payment],
    });
    const balances = await getBalances(tx, accountId);
    await publishToPlayer(tx, player.id, 'player.assets.changed', { balances });
    return balances;
  });
}
