import { z } from 'zod';
import { assetBalancesSchema } from './assets';

/**
 * What a player's radio towers have found out about others (spec 12.7, 20.12).
 * Everything is as it looks, not as it is: decoys count as the real thing.
 */
export const intelligenceResponseSchema = z.object({
  /** Units by army id. */
  armies: z.record(z.string().uuid(), assetBalancesSchema),
  /** Units inside, by building id. Garrisons that are empty are included. */
  garrisons: z.record(z.string().uuid(), assetBalancesSchema),
  /** Goods by convoy id. */
  convoys: z.record(z.string().uuid(), assetBalancesSchema),
});

export type IntelligenceResponse = z.infer<typeof intelligenceResponseSchema>;
