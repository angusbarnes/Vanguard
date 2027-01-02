import { z } from 'zod';
import { assetBalancesSchema } from './assets';
import { definitionIdSchema } from './definitions';

/**
 * Commodities market API contracts (spec 10.6, 20.11). The client works out what
 * an order costs with the same rules as the server, so it is told what the price
 * is made of.
 */

export const marketListingSchema = z.object({
  assetId: definitionIdSchema,
  /** What the market has, and so the most that can be bought. */
  stock: z.number().int().nonnegative(),
  /** What it pays for one, and what it asks for one, at the moment. */
  sellPrice: z.number(),
  /** Null while it has none. */
  buyPrice: z.number().nullable(),
  /** How much more it asks than it pays, as a fraction. */
  spread: z.number(),
  /** See `PriceState` in the game engine. */
  drift: z.number(),
  pressure: z.number(),
});

export const marketResponseSchema = z.object({
  /** What the server takes of the money in every order, in percent. */
  taxPercent: z.number(),
  listings: z.array(
    marketListingSchema.extend({
      /** What the market paid for one a real day ago; null if nobody knows. */
      dayAgo: z.number().nullable(),
    }),
  ),
});

/** What a chart can show. The points of the longer ones are further apart. */
export const MARKET_RANGES = {
  day: { hours: 24, everyMinutes: 5 },
  week: { hours: 7 * 24, everyMinutes: 60 },
  month: { hours: 30 * 24, everyMinutes: 4 * 60 },
} as const;
export type MarketRange = keyof typeof MARKET_RANGES;

export const marketHistoryQuerySchema = z.object({
  range: z.enum(['day', 'week', 'month']).default('day'),
});

export const marketHistoryResponseSchema = z.object({
  /** What the market paid for one, the oldest first. Real time. */
  points: z.array(z.object({ at: z.string(), price: z.number() })),
});

/**
 * Agreement to have the missing materials of an order bought from the market
 * (spec 8.8), for at most this many coins.
 */
export const buyMaterialsSchema = z.object({ maxCoins: z.number().int().nonnegative() });

/** What buying them would take: sent with the refusal `CAN_BUY_MATERIALS`. */
export const materialsOfferSchema = z.object({
  goods: assetBalancesSchema,
  /** In all, the market tax included. */
  coins: z.number().int().nonnegative(),
  tax: z.number().int().nonnegative(),
});
export type MaterialsOffer = z.infer<typeof materialsOfferSchema>;
export type BuyMaterials = z.infer<typeof buyMaterialsSchema>;

export const marketOrderRequestSchema = z.object({
  side: z.enum(['sell', 'buy']),
  assetId: definitionIdSchema,
  quantity: z.number().int().positive().max(1_000_000_000),
  /** The warehouse the goods come from or go to; the main inventory without one. */
  warehouseId: z.string().uuid().optional(),
  /** The least to accept, or the most to pay: the price may have moved meanwhile. */
  limit: z.number().int().nonnegative().optional(),
});

export const marketOrderResponseSchema = z.object({
  /** What was paid to or by the player, with the market tax counted in. */
  coins: z.number().int().nonnegative(),
  listing: marketListingSchema,
  balances: assetBalancesSchema,
});

const priceSchema = z.number().min(0.01).max(1_000_000);

/** What an admin does to one commodity (spec 22.6). */
export const updateCommodityRequestSchema = z.object({
  changes: z
    .object({
      /** What the market is to pay for one from now on. It drifts on from there. */
      price: priceSchema,
      /** Where the price is to drift, before what players do to it; null for the normal price. */
      target: priceSchema.nullable(),
      /** Null for the one of the definition. */
      spread: z.number().positive().max(1).nullable(),
      /** Goods to add to the stock, or to take out of it. */
      stock: z.number().int().min(-1_000_000_000).max(1_000_000_000),
    })
    .partial()
    .strict()
    .refine((c) => Object.keys(c).length > 0, 'Change at least one thing'),
  reason: z.string().trim().min(3, 'A reason is required').max(500),
});

export const adminMarketResponseSchema = z.object({
  commodities: z.array(
    marketListingSchema.extend({
      /** Where the price drifts by itself, at this time of the year. */
      normalPrice: z.number(),
      target: z.number().nullable(),
      defaultSpread: z.number(),
      /** What merchants fill the stock up to. */
      normalStock: z.number().int(),
    }),
  ),
});

export type MarketListing = z.infer<typeof marketListingSchema>;
export type MarketResponse = z.infer<typeof marketResponseSchema>;
export type MarketHistoryResponse = z.infer<typeof marketHistoryResponseSchema>;
export type MarketOrderRequest = z.infer<typeof marketOrderRequestSchema>;
export type MarketOrderResponse = z.infer<typeof marketOrderResponseSchema>;
export type UpdateCommodityRequest = z.infer<typeof updateCommodityRequestSchema>;
export type AdminMarketResponse = z.infer<typeof adminMarketResponseSchema>;
