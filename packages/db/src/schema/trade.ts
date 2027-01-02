import { index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { assetAccounts, assetDefinitions, assetInstances } from './assets';
import { buildings } from './buildings';
import { players } from './players';
import { worlds } from './world';

/**
 * Trade offers (spec 10, 18.8). Timestamps are game time, except `expires_at`. An offer is never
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
export const tradeOrderSideEnum = pgEnum('trade_order_side', ['buy', 'sell']);

/** What trading posts have been told to buy and sell (spec 10.7). */
export const tradeOrders = pgTable(
  'trade_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    ownerPlayerId: uuid('owner_player_id')
      .notNull()
      .references(() => players.id),
    buildingId: uuid('building_id')
      .notNull()
      .references(() => buildings.id, { onDelete: 'cascade' }),
    side: tradeOrderSideEnum('side').notNull(),
    assetDefinitionId: text('asset_definition_id')
      .notNull()
      .references(() => assetDefinitions.id),
    quantity: integer('quantity').notNull(),
    /** Coins for all of it. */
    price: integer('price').notNull(),
    /** Null for an order that is posted once, and gone when its offer closes. */
    repeatHours: integer('repeat_hours'),
    /** Real time. */
    nextPostAt: timestamp('next_post_at', { withTimezone: true }),
    problem: text('problem'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('trade_orders_building_idx').on(t.buildingId)],
);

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
    /** Null for an open listing, until somebody accepts it. */
    recipientPlayerId: uuid('recipient_player_id').references(() => players.id),
    status: tradeStatusEnum('status').notNull().default('open'),
    /** Holds what is offered while the offer is open (spec 10.2). */
    escrowAccountId: uuid('escrow_account_id')
      .notNull()
      .unique()
      .references(() => assetAccounts.id),
    /** The seller's garrison for units asked for. */
    receiveAtBuildingId: uuid('receive_at_building_id').references(() => buildings.id),
    /**
     * The seller's stores: where the goods offered came from and go back to, and
     * where those asked for are sent. Null for the main inventory.
     */
    goodsFromBuildingId: uuid('goods_from_building_id').references(() => buildings.id),
    goodsToBuildingId: uuid('goods_to_building_id').references(() => buildings.id),
    /** The seller's account for money, both offered and asked for. Null if there is none in it. */
    moneyAccountId: uuid('money_account_id').references(() => assetAccounts.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    /** Real time (spec 5.6). */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    /** Why it was voided. */
    closedReason: text('closed_reason'),
    /** The trade order that posted it, which may be gone by now. */
    postOrderId: uuid('post_order_id'),
  },
  (t) => [
    index('trade_offers_seller_idx').on(t.sellerPlayerId, t.status),
    index('trade_offers_world_idx').on(t.worldId, t.status),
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
export type TradeOrderRow = typeof tradeOrders.$inferSelect;
export type TradeOfferLineRow = typeof tradeOfferLines.$inferSelect;
