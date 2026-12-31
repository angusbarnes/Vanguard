import { index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { assetAccounts, assetDefinitions, assetInstances } from './assets';
import { buildings } from './buildings';
import { players } from './players';
import { worlds } from './world';

/**
 * Trade offers (spec 10, 18.8). Timestamps are game time. An offer is never
 * deleted: closed ones are the history.
 */

export const tradeStatusEnum = pgEnum('trade_status', [
  'open',
  'accepted',
  'declined',
  'cancelled',
  'expired',
  'void',
]);

export const tradeSideEnum = pgEnum('trade_side', ['offer', 'request']);

export const tradeOffers = pgTable(
  'trade_offers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    sellerPlayerId: uuid('seller_player_id')
      .notNull()
      .references(() => players.id),
    recipientPlayerId: uuid('recipient_player_id')
      .notNull()
      .references(() => players.id),
    status: tradeStatusEnum('status').notNull().default('open'),
    /** Holds what is offered while the offer is open (spec 10.2). */
    escrowAccountId: uuid('escrow_account_id')
      .notNull()
      .unique()
      .references(() => assetAccounts.id),
    /** The seller's garrison for units asked for. */
    receiveAtBuildingId: uuid('receive_at_building_id').references(() => buildings.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    /** Why it was voided. */
    closedReason: text('closed_reason'),
  },
  (t) => [
    index('trade_offers_seller_idx').on(t.sellerPlayerId, t.status),
    index('trade_offers_recipient_idx').on(t.recipientPlayerId, t.status),
  ],
);

export const tradeOfferLines = pgTable(
  'trade_offer_lines',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    tradeOfferId: uuid('trade_offer_id')
      .notNull()
      .references(() => tradeOffers.id, { onDelete: 'cascade' }),
    side: tradeSideEnum('side').notNull(),
    assetDefinitionId: text('asset_definition_id')
      .notNull()
      .references(() => assetDefinitions.id),
    quantity: integer('quantity').notNull(),
    /** A building or trophy. */
    assetInstanceId: uuid('asset_instance_id').references(() => assetInstances.id),
    /** For a building, the one; for units offered, where they came from and go back to. */
    buildingId: uuid('building_id').references(() => buildings.id),
  },
  (t) => [
    index('trade_offer_lines_offer_idx').on(t.tradeOfferId),
    index('trade_offer_lines_building_idx').on(t.buildingId),
  ],
);

export type TradeStatus = (typeof tradeStatusEnum.enumValues)[number];
export type TradeOfferRow = typeof tradeOffers.$inferSelect;
export type TradeOfferLineRow = typeof tradeOfferLines.$inferSelect;
