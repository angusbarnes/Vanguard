import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { players } from './players';
import { worlds } from './world';

/**
 * Assets and the ledger (spec 9, 18.3).
 *
 * Only the ledger service (apps/server/src/assets/ledger.ts) may write to
 * balances, instances, transactions, journal entries, movements and flows.
 * The journal has coins, trophies and buildings, for ever: database triggers make
 * it append-only. Of goods and units there are only totals, and a history of a
 * month (spec 9.5).
 */

export const assetClassEnum = pgEnum('asset_class', ['fungible', 'unique']);
export const accountTypeEnum = pgEnum('account_type', [
  'PLAYER',
  'BANK',
  'BUILDING',
  'ARMY',
  'ESCROW',
  'CONVOY',
  'MARKET',
  'SYSTEM',
]);
export const assetInstanceStatusEnum = pgEnum('asset_instance_status', ['active', 'destroyed']);

export const assetDefinitions = pgTable('asset_definitions', {
  /** Stable code, e.g. `iron` or `mine`; the same id the static definitions use. */
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  assetClass: assetClassEnum('asset_class').notNull(),
  isTradeable: boolean('is_tradeable').notNull(),
  isStackable: boolean('is_stackable').notNull(),
  properties: jsonb('properties').$type<Record<string, unknown>>().notNull().default({}),
  /** `static` definitions are synced from code; later features may create others at runtime. */
  source: text('source').notNull().default('static'),
  retiredAt: timestamp('retired_at', { withTimezone: true }),
});

export const assetAccounts = pgTable(
  'asset_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    accountType: accountTypeEnum('account_type').notNull(),
    /** PLAYER accounts only. Who has a BANK account is in `bank_accounts`. A building's account belongs to whoever owns the building. */
    ownerPlayerId: uuid('owner_player_id').references(() => players.id),
    /** SYSTEM accounts only, e.g. `production`. */
    systemKey: text('system_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('asset_accounts_world_player_unique').on(t.worldId, t.ownerPlayerId),
    uniqueIndex('asset_accounts_world_system_key_unique').on(t.worldId, t.systemKey),
    check(
      'asset_accounts_owner_matches_type',
      sql`(${t.accountType} = 'PLAYER') = (${t.ownerPlayerId} is not null)
        and (${t.accountType} = 'SYSTEM') = (${t.systemKey} is not null)`,
    ),
  ],
);

/** Current holdings. SYSTEM accounts have no rows here, so no balance may be negative. */
export const assetBalances = pgTable(
  'asset_balances',
  {
    accountId: uuid('account_id')
      .notNull()
      .references(() => assetAccounts.id, { onDelete: 'cascade' }),
    assetDefinitionId: text('asset_definition_id')
      .notNull()
      .references(() => assetDefinitions.id),
    quantity: bigint('quantity', { mode: 'number' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.assetDefinitionId] }),
    check('asset_balances_not_negative', sql`${t.quantity} >= 0`),
  ],
);

export const assetInstances = pgTable(
  'asset_instances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assetDefinitionId: text('asset_definition_id')
      .notNull()
      .references(() => assetDefinitions.id),
    /** Current holder: the source of truth for ownership. */
    accountId: uuid('account_id')
      .notNull()
      .references(() => assetAccounts.id),
    instanceProperties: jsonb('instance_properties')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    status: assetInstanceStatusEnum('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('asset_instances_account_id_idx').on(t.accountId)],
);

export const assetTransactions = pgTable(
  'asset_transactions',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id),
    transactionType: text('transaction_type').notNull(),
    /** Null when the game itself acted, e.g. automatic collection. */
    actorPlayerId: uuid('actor_player_id').references(() => players.id),
    referenceType: text('reference_type'),
    referenceId: text('reference_id'),
    description: text('description').notNull(),
    gameTime: timestamp('game_time', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('asset_transactions_reference_idx').on(t.referenceType, t.referenceId),
    index('asset_transactions_actor_idx').on(t.actorPlayerId, t.transactionType),
    index('asset_transactions_created_idx').on(t.createdAt),
  ],
);

export const assetJournalEntries = pgTable(
  'asset_journal_entries',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    transactionId: bigint('transaction_id', { mode: 'number' })
      .notNull()
      .references(() => assetTransactions.id),
    accountId: uuid('account_id')
      .notNull()
      .references(() => assetAccounts.id),
    assetDefinitionId: text('asset_definition_id')
      .notNull()
      .references(() => assetDefinitions.id),
    quantityDelta: bigint('quantity_delta', { mode: 'number' }).notNull(),
    uniqueAssetInstanceId: uuid('unique_asset_instance_id').references(() => assetInstances.id),
  },
  (t) => [
    index('asset_journal_entries_transaction_idx').on(t.transactionId),
    index('asset_journal_entries_account_idx').on(t.accountId, t.transactionId),
    index('asset_journal_entries_instance_idx').on(t.uniqueAssetInstanceId),
    check(
      'asset_journal_entries_delta_valid',
      sql`${t.quantityDelta} <> 0
        and (${t.uniqueAssetInstanceId} is null or ${t.quantityDelta} in (-1, 1))`,
    ),
  ],
);

/**
 * What a transaction changed in the main inventory of a player, apart from what is
 * in the journal. Only for the player to read, and deleted after a month.
 */
export const goodsMovements = pgTable(
  'goods_movements',
  {
    transactionId: bigint('transaction_id', { mode: 'number' })
      .notNull()
      .references(() => assetTransactions.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    /** Signed amounts by asset id. */
    changes: jsonb('changes').$type<Record<string, number>>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.transactionId] }),
    index('goods_movements_transaction_idx').on(t.transactionId),
  ],
);

/**
 * How many goods and units a player got and lost on a real day, wherever they
 * were, by the type of transaction. Moving them between one's own stores is
 * neither. All of them together are what there is in the world.
 */
export const goodsFlows = pgTable(
  'goods_flows',
  {
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    /** UTC. */
    day: date('day', { mode: 'string' }).notNull(),
    /** A player. Or the world itself, for what belongs to nobody, like the stock of the market. */
    ownerId: uuid('owner_id').notNull(),
    transactionType: text('transaction_type').notNull(),
    assetDefinitionId: text('asset_definition_id')
      .notNull()
      .references(() => assetDefinitions.id),
    gained: bigint('gained', { mode: 'number' }).notNull().default(0),
    lost: bigint('lost', { mode: 'number' }).notNull().default(0),
  },
  (t) => [
    primaryKey({
      name: 'goods_flows_pk',
      columns: [t.worldId, t.ownerId, t.day, t.transactionType, t.assetDefinitionId],
    }),
  ],
);

export type AssetAccountRow = typeof assetAccounts.$inferSelect;
export type AssetInstanceRow = typeof assetInstances.$inferSelect;
