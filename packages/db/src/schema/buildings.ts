import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { assetAccounts, assetInstances } from './assets';
import { players } from './players';
import { tileResourceDeposits, worlds } from './world';

/** Buildings (spec 18.4). Timestamps are game time, except `created_at`. */

export const buildingStatusEnum = pgEnum('building_status', [
  'under_construction',
  'active',
  'destroyed',
]);

export const buildings = pgTable(
  'buildings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id),
    /** Building definition id. */
    buildingType: text('building_type').notNull(),
    assetInstanceId: uuid('asset_instance_id')
      .notNull()
      .unique()
      .references(() => assetInstances.id),
    /** Copy of the asset instance's holder, for queries. Must change together with it. */
    ownerPlayerId: uuid('owner_player_id')
      .notNull()
      .references(() => players.id),
    inventoryAccountId: uuid('inventory_account_id')
      .notNull()
      .unique()
      .references(() => assetAccounts.id),
    tileX: integer('tile_x').notNull(),
    tileY: integer('tile_y').notNull(),
    /** The deposit this building works, for mines and lumbermills. */
    depositId: bigint('deposit_id', { mode: 'number' }).references(() => tileResourceDeposits.id),
    health: integer('health').notNull(),
    status: buildingStatusEnum('status').notNull(),
    constructionStartedAt: timestamp('construction_started_at', { withTimezone: true }).notNull(),
    constructionCompletesAt: timestamp('construction_completes_at', {
      withTimezone: true,
    }).notNull(),
    /** Given by the owner; capitals only. */
    name: text('name'),
    /** Production is accounted for up to this moment; null until construction completes. */
    lastProductionAt: timestamp('last_production_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One standing building per tile, and one per deposit (spec 6.5).
    uniqueIndex('buildings_tile_unique')
      .on(t.worldId, t.tileX, t.tileY)
      .where(sql`${t.status} <> 'destroyed'`),
    uniqueIndex('buildings_deposit_unique')
      .on(t.depositId)
      .where(sql`${t.status} <> 'destroyed'`),
    index('buildings_owner_idx').on(t.ownerPlayerId),
    index('buildings_type_idx').on(t.buildingType),
    check(
      'buildings_active_has_production_time',
      sql`${t.status} <> 'active' or ${t.lastProductionAt} is not null`,
    ),
  ],
);

export type BuildingRow = typeof buildings.$inferSelect;
