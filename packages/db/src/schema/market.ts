import { doublePrecision, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { assetDefinitions } from './assets';
import { worlds } from './world';

/**
 * What the prices of the commodities market are made of (spec 10.6, 18.14). What
 * it has in stock is in the ledger. A commodity without a row is at its base price.
 */
export const marketPrices = pgTable(
  'market_prices',
  {
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    assetId: text('asset_id')
      .notNull()
      .references(() => assetDefinitions.id),
    /** Logarithm of the price without the players, compared to the base price. */
    drift: doublePrecision('drift').notNull().default(0),
    /** How much the drift changes per step, besides the noise. */
    trend: doublePrecision('trend').notNull().default(0),
    /** What players sold more than they bought, as far as it is not forgotten. */
    pressure: doublePrecision('pressure').notNull().default(0),
    /** Set by an admin, instead of the one of the definition. */
    spread: doublePrecision('spread'),
    /** The drift that an admin aims for, instead of the normal price. */
    target: doublePrecision('target'),
    /** Real time of the last price step; null before the first. */
    steppedAt: timestamp('stepped_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.worldId, t.assetId] })],
);

/** What the market paid at each price step. Thinned out and deleted with age (spec 19.3). */
export const marketPriceHistory = pgTable(
  'market_price_history',
  {
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    assetId: text('asset_id')
      .notNull()
      .references(() => assetDefinitions.id),
    /** Real time. */
    at: timestamp('at', { withTimezone: true }).notNull(),
    price: doublePrecision('price').notNull(),
  },
  (t) => [primaryKey({ columns: [t.worldId, t.assetId, t.at] })],
);

export type MarketPriceRow = typeof marketPrices.$inferSelect;
