import { z } from 'zod';

/**
 * What an admin can change while the game runs (spec 22.5). The defaults come
 * from the game configuration; a world stores only what was changed.
 */
export const worldSettingsSchema = z.object({
  /** Share of all the coins of each player that the server takes each real day, in percent. */
  serverTariffPercent: z.number().min(0).max(100),
  /** Share of the money in every order on the market that goes to the server, in percent. */
  marketTaxPercent: z.number().min(0).max(100),
  /** Whether market prices move at random. Otherwise they go to the normal price, or an admin's target. */
  marketDrift: z.boolean(),
});

export const updateWorldSettingsRequestSchema = z.object({
  changes: worldSettingsSchema
    .partial()
    .strict()
    .refine((c) => Object.keys(c).length > 0, 'Change at least one setting'),
  reason: z.string().trim().min(3, 'A reason is required').max(500),
});

export type WorldSettings = z.infer<typeof worldSettingsSchema>;
export type UpdateWorldSettingsRequest = z.infer<typeof updateWorldSettingsRequestSchema>;
export interface WorldSettingsResponse {
  settings: WorldSettings;
  defaults: WorldSettings;
}
