import { z } from 'zod';
import { assetBalancesSchema } from './assets';
import { definitionIdSchema } from './definitions';

/**
 * Commodities market API contracts (spec 10.6, 20.11). Prices follow from the
 * stock and the definitions, so the client works them out with the same rules.
 */

export const marketListingSchema = z.object({
  assetId: definitionIdSchema,
  /** What players have sold to the market, and can buy from it. */
  stock: z.number().int().nonnegative(),
  /** What it pays for one, and what it asks for one, at the moment. */
  sellPrice: z.number(),
  /** Null while it has none. */
  buyPrice: z.number().nullable(),
});

export const marketResponseSchema = z.object({
  listings: z.array(marketListingSchema),
  /** How much more it asks than it pays, as a fraction. */
  spread: z.number(),
});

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
  /** What was paid to or by the player. */
  coins: z.number().int().nonnegative(),
  listing: marketListingSchema,
  balances: assetBalancesSchema,
});

export type MarketListing = z.infer<typeof marketListingSchema>;
export type MarketResponse = z.infer<typeof marketResponseSchema>;
export type MarketOrderRequest = z.infer<typeof marketOrderRequestSchema>;
export type MarketOrderResponse = z.infer<typeof marketOrderResponseSchema>;
