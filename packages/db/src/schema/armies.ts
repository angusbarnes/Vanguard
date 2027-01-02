import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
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

/** How an army behaves in battle (spec 14.12). */
export const armyStanceEnum = pgEnum('army_stance', ['standard', 'assault', 'hold']);

/** What an army's guns are ordered to fire at (spec 14.10). */
type BombardmentColumn =
  { kind: 'building' | 'army'; id: string } | { kind: 'battle'; id: string; side: 1 | 2 };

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
    /** Random at first, for example "75th Battalion"; the owner can change it. Not necessarily unique. */
    name: text('name').notNull(),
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
    /** Where it turns between the two, in order (spec 12.8). */
    via: jsonb('via').$type<{ x: number; y: number }[]>().notNull().default([]),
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
    stance: armyStanceEnum('stance').notNull().default('standard'),
    /** Damage by unit type that has not yet cost a unit, as it was at `woundedAt`. It heals. */
    wounds: jsonb('wounds').$type<Record<string, number>>().notNull().default({}),
    woundedAt: timestamp('wounded_at', { withTimezone: true })
      .notNull()
      .default(sql`'epoch'`),
    bombard: jsonb('bombard').$type<BombardmentColumn>(),
    nextBombardAt: timestamp('next_bombard_at', { withTimezone: true }),
    /** The convoy it is sent to raid (spec 8.10). */
    targetConvoyId: uuid('target_convoy_id'),
    /** Whether it raids every convoy of others that comes close. */
    raiding: boolean('raiding').notNull().default(false),
    /** The convoy of its owner that it protects, and stays with. */
    escortConvoyId: uuid('escort_convoy_id'),
    /** While delivering traded units: the other party, whose forces leave it alone. */
    safeConductPlayerId: uuid('safe_conduct_player_id').references(() => players.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('armies_arrive_after_departure', sql`${t.arrivalAt} >= ${t.departureAt}`),
    check(
      'armies_target_has_order',
      sql`(${t.targetBuildingId} is null) = (${t.targetOrder} is null)`,
    ),
  ],
);

export type ArmyRow = typeof armies.$inferSelect;
