import { z } from 'zod';
import { mapPointSchema } from './armies';
import { assetBalancesSchema, uniqueAssetSchema } from './assets';
import { playerColourSchema } from './auth';
import { cargoSchema } from './buildings';

/**
 * Convoy API contracts (spec 8.10, 20.10). Positions are in tiles, with
 * decimals. All timestamps are game time (ISO 8601).
 */

export const convoyKindSchema = z.enum(['transfer', 'trade', 'plunder']);

export const convoySchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string().uuid(),
  ownerName: z.string(),
  ownerColour: playerColourSchema,
  start: mapPointSchema,
  destination: mapPointSchema,
  departureAt: z.string(),
  arrivalAt: z.string(),
  /** Nobody can raid it before this moment. */
  raidableFrom: z.string(),
  /** How many goods and trophies it carries. */
  size: z.number().int().nonnegative(),
  /** For the owner only; null for everybody else. */
  kind: convoyKindSchema.nullable(),
  toBuildingId: z.string().uuid().nullable(),
  goods: assetBalancesSchema.nullable(),
  trophies: z.array(uniqueAssetSchema.omit({ buildingId: true })).nullable(),
});

export const convoyListResponseSchema = z.object({ convoys: z.array(convoySchema) });
export const convoyResponseSchema = z.object({ convoy: convoySchema });

/** Sends goods from one store to another: warehouses, or a capital for the main inventory. */
export const sendConvoyRequestSchema = cargoSchema.extend({
  fromBuildingId: z.string().uuid(),
  toBuildingId: z.string().uuid(),
});

/** Sends an army after a convoy. */
export const raidConvoyRequestSchema = z.object({ convoyId: z.string().uuid() });

/** Whether an army raids every convoy of others that comes close. */
export const setRaidingRequestSchema = z.object({ raiding: z.boolean() });

export type ConvoyKind = z.infer<typeof convoyKindSchema>;
export type Convoy = z.infer<typeof convoySchema>;
export type ConvoyListResponse = z.infer<typeof convoyListResponseSchema>;
export type ConvoyResponse = z.infer<typeof convoyResponseSchema>;
export type SendConvoyRequest = z.input<typeof sendConvoyRequestSchema>;
