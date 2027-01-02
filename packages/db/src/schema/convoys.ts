import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { armies } from './armies';
import { assetAccounts } from './assets';
import { buildings } from './buildings';
import { players } from './players';
import { tradeOffers } from './trade';
import { worlds } from './world';

/**
 * Convoys: goods on their way between stores (spec 8.10, 18.11). Positions are in
 * tiles, with decimals; timestamps are game time, except `created_at`. Those that
 * have arrived are kept, because the ledger's history refers to them.
 */

export const convoyStatusEnum = pgEnum('convoy_status', ['travelling', 'arrived', 'plundered']);

/** Why it was sent: by its owner, as part of a trade, or after a raid. */
export const convoyKindEnum = pgEnum('convoy_kind', ['transfer', 'trade', 'plunder']);

/** What came of the last time that a schedule was due (spec 8.15). */
export const scheduleOutcomeEnum = pgEnum('schedule_outcome', [
  'sent',
  'on_the_road',
  'nothing',
  'no_room',
  'damaged',
  'awaiting_escort',
  'no_way',
]);

/** How much of an item goes with each convoy, and how much always stays behind. */
type ScheduledGoods = Record<string, { amount: number; keep: number }>;

/** Convoys that leave again and again by themselves (spec 8.15, 18.11). */
export const convoySchedules = pgTable(
  'convoy_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    ownerPlayerId: uuid('owner_player_id')
      .notNull()
      .references(() => players.id),
    fromBuildingId: uuid('from_building_id')
      .notNull()
      .references(() => buildings.id),
    toBuildingId: uuid('to_building_id')
      .notNull()
      .references(() => buildings.id),
    goods: jsonb('goods').$type<ScheduledGoods>().notNull(),
    /** Game time from one departure to the next. */
    intervalMinutes: integer('interval_minutes').notNull(),
    /** Game time. Null while it is paused. */
    nextDepartureAt: timestamp('next_departure_at', { withTimezone: true }),
    /** Goes along every time, and walks back in between. */
    escortArmyId: uuid('escort_army_id').references(() => armies.id),
    /** Null until it was due once. */
    lastOutcome: scheduleOutcomeEnum('last_outcome'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('convoy_schedules_owner_idx').on(t.ownerPlayerId),
    check('convoy_schedules_interval_positive', sql`${t.intervalMinutes} > 0`),
  ],
);

export const convoys = pgTable(
  'convoys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    ownerPlayerId: uuid('owner_player_id')
      .notNull()
      .references(() => players.id),
    kind: convoyKindEnum('kind').notNull(),
    status: convoyStatusEnum('status').notNull().default('travelling'),
    /** The store it left from, to which it turns back if there is no way on. Null for plunder. */
    fromBuildingId: uuid('from_building_id'),
    /** Holds the goods. */
    inventoryAccountId: uuid('inventory_account_id')
      .notNull()
      .unique()
      .references(() => assetAccounts.id),
    /** The warehouse it goes to, or a capital, which stands for the main inventory. */
    toBuildingId: uuid('to_building_id')
      .notNull()
      .references(() => buildings.id),
    startX: doublePrecision('start_x').notNull(),
    startY: doublePrecision('start_y').notNull(),
    destinationX: doublePrecision('destination_x').notNull(),
    destinationY: doublePrecision('destination_y').notNull(),
    /** Where it turns between the two, in order (spec 12.8). */
    via: jsonb('via').$type<{ x: number; y: number }[]>().notNull().default([]),
    departureAt: timestamp('departure_at', { withTimezone: true }).notNull(),
    arrivalAt: timestamp('arrival_at', { withTimezone: true }).notNull(),
    /** Nobody can raid it before this moment. */
    raidableFrom: timestamp('raidable_from', { withTimezone: true }).notNull(),
    /** The trade it delivers, and the other party of that, who cannot raid it. */
    tradeOfferId: uuid('trade_offer_id').references(() => tradeOffers.id, { onDelete: 'cascade' }),
    safeFromPlayerId: uuid('safe_from_player_id').references(() => players.id),
    /** The schedule that it was sent by, as long as there is that. */
    scheduleId: uuid('schedule_id').references(() => convoySchedules.id, { onDelete: 'set null' }),
    /** The players who have had their toll from it (spec 8.11). */
    tolledBy: uuid('tolled_by').array().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('convoys_world_idx').on(t.worldId, t.status),
    index('convoys_destination_idx').on(t.toBuildingId, t.status),
  ],
);

export type ConvoyRow = typeof convoys.$inferSelect;
export type ConvoyScheduleRow = typeof convoySchedules.$inferSelect;
