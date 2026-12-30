import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  integer,
  pgEnum,
  pgTable,
  smallint,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { assetAccounts } from './assets';
import { battles } from './battles';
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
    /** Counts up per player and is never reused: "Army 3". */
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
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('armies_number_unique').on(t.worldId, t.ownerPlayerId, t.number),
    check('armies_arrive_after_departure', sql`${t.arrivalAt} >= ${t.departureAt}`),
  ],
);

export type ArmyRow = typeof armies.$inferSelect;
