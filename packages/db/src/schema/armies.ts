import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  integer,
  pgEnum,
  pgTable,
  smallint,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { assetAccounts } from './assets';
import { battles } from './battles';
import { buildings } from './buildings';
import { players } from './players';
import { worlds } from './world';

/**
 * Armies (spec 18.5). Positions are in tiles, with decimals; timestamps are
 * game time, except `created_at`.
 *
 * Only the current leg is stored. Where the army is, and whether it is
 * moving, follows from the leg and the game clock. A standing army has a leg
 * from its position to itself.
 */

export const armyStatusEnum = pgEnum('army_status', ['active', 'disbanded']);

/** What an army is to do at the building it is sent to. */
export const buildingOrderEnum = pgEnum('building_order', ['station', 'attack']);

export const armies = pgTable(
  'armies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id),
    ownerPlayerId: uuid('owner_player_id')
      .notNull()
      .references(() => players.id),
    /** Its name, "Army 3": the lowest one free among the owner's active armies. */
    number: integer('number').notNull(),
    /** Holds the units. */
    inventoryAccountId: uuid('inventory_account_id')
      .notNull()
      .unique()
      .references(() => assetAccounts.id),
    /** Disbanded armies are kept, because the ledger's history refers to them. */
    status: armyStatusEnum('status').notNull().default('active'),
    startX: doublePrecision('start_x').notNull(),
    startY: doublePrecision('start_y').notNull(),
    destinationX: doublePrecision('destination_x').notNull(),
    destinationY: doublePrecision('destination_y').notNull(),
    departureAt: timestamp('departure_at', { withTimezone: true }).notNull(),
    arrivalAt: timestamp('arrival_at', { withTimezone: true }).notNull(),
    /** The battle it is in, also while retreating from it. */
    battleId: uuid('battle_id').references(() => battles.id),
    /** Cannot be drawn into a battle before this moment. */
    engageableFrom: timestamp('engageable_from', { withTimezone: true })
      .notNull()
      .default(sql`'epoch'`),
    pursuitTargetArmyId: uuid('pursuit_target_army_id'),
    joinBattleId: uuid('join_battle_id').references(() => battles.id),
    joinSide: smallint('join_side').$type<1 | 2>(),
    /** Armies that won together leave each other alone until one gets an order. */
    victoryBattleId: uuid('victory_battle_id').references(() => battles.id),
    targetBuildingId: uuid('target_building_id').references(() => buildings.id),
    targetOrder: buildingOrderEnum('target_order'),
    /** Set while it attacks its target building. */
    nextStrikeAt: timestamp('next_strike_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // A disbanded army gives its number back.
    uniqueIndex('armies_number_unique')
      .on(t.worldId, t.ownerPlayerId, t.number)
      .where(sql`${t.status} = 'active'`),
    check('armies_arrive_after_departure', sql`${t.arrivalAt} >= ${t.departureAt}`),
    check(
      'armies_target_has_order',
      sql`(${t.targetBuildingId} is null) = (${t.targetOrder} is null)`,
    ),
  ],
);

export type ArmyRow = typeof armies.$inferSelect;
