import { doublePrecision, index, pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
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
    departureAt: timestamp('departure_at', { withTimezone: true }).notNull(),
    arrivalAt: timestamp('arrival_at', { withTimezone: true }).notNull(),
    /** Nobody can raid it before this moment. */
    raidableFrom: timestamp('raidable_from', { withTimezone: true }).notNull(),
    /** The trade it delivers, and the other party of that, who cannot raid it. */
    tradeOfferId: uuid('trade_offer_id').references(() => tradeOffers.id, { onDelete: 'cascade' }),
    safeFromPlayerId: uuid('safe_from_player_id').references(() => players.id),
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
