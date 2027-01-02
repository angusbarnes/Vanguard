import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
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
    /** People living here (spec 7.5); 0 for buildings that nobody lives in. */
    population: integer('population').notNull().default(0),
    /** Since when it has been damaged; null while it is whole. Most buildings stop working at this moment. */
    damagedAt: timestamp('damaged_at', { withTimezone: true }),
    /** Set while it is being repaired, or waits for a builder who will (spec 7.4, 16.5). */
    repairStartedAt: timestamp('repair_started_at', { withTimezone: true }),
    repairCompletesAt: timestamp('repair_completes_at', { withTimezone: true }),
    /** When its guns can fire again (spec 16.8). Null until they have fired. */
    nextFireAt: timestamp('next_fire_at', { withTimezone: true }),
    /**
     * What its owner paid to have it built, which cancelling gives back and taking
     * it down gives a part of (spec 7.8). Empty if it was free. Null for one from
     * before this was written down.
     */
    paidCost: jsonb('paid_cost').$type<Record<string, number>>(),
    /** Its owner took it down: it is gone like a destroyed one, but was not lost. */
    dismantled: boolean('dismantled').notNull().default(false),
    /** Destroyed buildings are kept as a record. */
    destroyedAt: timestamp('destroyed_at', { withTimezone: true }),
    destroyedByPlayerId: uuid('destroyed_by_player_id').references(() => players.id),
    /** The units inside attack enemies who come close (spec 16.4). */
    defensive: boolean('defensive').notNull().default(false),
    /** For a warehouse: collects from the buildings around it, and supplies them (spec 8.9). */
    autoCollect: boolean('auto_collect').notNull().default(false),
    autoSupply: boolean('auto_supply').notNull().default(false),
    /**
     * The store that all it makes goes to, and the only one that it takes what it
     * needs from (spec 8.14). Null for what happens around warehouses and capitals.
     */
    deliverToId: uuid('deliver_to_id').references((): AnyPgColumn => buildings.id),
    drawFromId: uuid('draw_from_id').references((): AnyPgColumn => buildings.id),
    /** For a warehouse: the most it takes of an item. Others are only limited by its size. */
    itemLimits: jsonb('item_limits').$type<Record<string, number>>().notNull().default({}),
    /** For one with an upkeep: the time that has been paid for without a gap (spec 7.6). */
    suppliedFrom: timestamp('supplied_from', { withTimezone: true }),
    suppliedUntil: timestamp('supplied_until', { withTimezone: true }),
    /** What it grows, if its owner can choose (spec 8.7). Null until they have. */
    cropId: text('crop_id'),
    /** What it makes over and over, in a building that works continuously (spec 11.2). */
    continuousRecipeId: text('continuous_recipe_id'),
    status: buildingStatusEnum('status').notNull(),
    /** In the future for a building that waits for a builder (spec 7.4). */
    constructionStartedAt: timestamp('construction_started_at', { withTimezone: true }).notNull(),
    constructionCompletesAt: timestamp('construction_completes_at', {
      withTimezone: true,
    }).notNull(),
    /** Given by the owner; capitals and warehouses only. */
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
      'buildings_destroyed_has_time',
      sql`(${t.status} = 'destroyed') = (${t.destroyedAt} is not null)`,
    ),
    check('buildings_standing_has_health', sql`(${t.status} = 'destroyed') = (${t.health} <= 0)`),
    check(
      'buildings_repair_has_times',
      sql`(${t.repairStartedAt} is null) = (${t.repairCompletesAt} is null)
        and (${t.repairCompletesAt} is null or ${t.damagedAt} is not null)`,
    ),
    check(
      'buildings_active_has_production_time',
      sql`${t.status} <> 'active' or ${t.lastProductionAt} is not null`,
    ),
  ],
);

/**
 * How many buildings of a type a player has founded for free (spec 7.2). Only
 * counted up, so selling or losing a building does not take a founding back.
 */
export const buildingFoundings = pgTable(
  'building_foundings',
  {
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    buildingType: text('building_type').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.worldId, t.playerId, t.buildingType] }),
    check('building_foundings_positive', sql`${t.count} > 0`),
  ],
);

export type BuildingRow = typeof buildings.$inferSelect;
