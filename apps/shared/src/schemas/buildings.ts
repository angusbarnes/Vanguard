import { z } from 'zod';
import { assetBalancesSchema } from './assets';
import { assetAmountsSchema, definitionIdSchema } from './definitions';

/** Building API contracts (spec 20.3). All timestamps are game time (ISO 8601). */

export const buildingStatusSchema = z.enum(['under_construction', 'active', 'destroyed']);

/** What every player may see about a building. */
export const publicBuildingSchema = z.object({
  id: z.string().uuid(),
  buildingType: z.string(),
  ownerId: z.string().uuid(),
  ownerName: z.string(),
  x: z.number().int(),
  y: z.number().int(),
  status: buildingStatusSchema,
  constructionStartedAt: z.string(),
  constructionCompletesAt: z.string(),
});

export const depositRefSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  resourceId: definitionIdSchema,
});

/**
 * Production state. `stored` is what was in storage at `lastProductionAt`;
 * the client can extrapolate from there with the engine's production maths.
 * `available` is the server's own figure at the time of the response.
 */
export const buildingProductionSchema = z.object({
  assetId: z.string(),
  ratePerHour: z.number(),
  capacity: z.number().int(),
  stored: z.number().int(),
  lastProductionAt: z.string().nullable(),
  available: z.number().int(),
});

/** What the owner sees. */
export const ownedBuildingSchema = publicBuildingSchema.extend({
  inventoryAccountId: z.string().uuid(),
  deposit: depositRefSchema.extend({ abundanceGradeId: z.string() }).nullable(),
  production: buildingProductionSchema.nullable(),
});

export const buildingListResponseSchema = z.object({
  buildings: z.array(ownedBuildingSchema),
  /** Building types whose free first construction this player has not used yet. */
  freeConstructions: z.array(z.string()),
});

export const publicBuildingListResponseSchema = z.object({
  buildings: z.array(publicBuildingSchema),
});

export const buildingDetailResponseSchema = z.discriminatedUnion('owned', [
  z.object({ owned: z.literal(true), building: ownedBuildingSchema }),
  z.object({ owned: z.literal(false), building: publicBuildingSchema }),
]);

export const buildingInventoryResponseSchema = z.object({
  accountId: z.string().uuid(),
  /** Everything that can be collected now, including production not yet written to the ledger. */
  balances: assetBalancesSchema,
});

export const constructBuildingRequestSchema = z.object({
  buildingType: definitionIdSchema,
  x: z.number().int(),
  y: z.number().int(),
  /** Required for buildings that work a deposit. */
  deposit: depositRefSchema.optional(),
});

export const collectRequestSchema = z.object({
  /** Amounts to collect; omit to collect everything. */
  assets: assetAmountsSchema.optional(),
});

export const collectAllRequestSchema = z.object({
  /** Only collect from buildings within this capital's collection radius. */
  capitalId: z.string().uuid().optional(),
});

export const constructBuildingResponseSchema = z.object({
  building: ownedBuildingSchema,
  balances: assetBalancesSchema,
});

export const collectResponseSchema = z.object({
  collected: assetBalancesSchema,
  balances: assetBalancesSchema,
});

export const buildingIdParamsSchema = z.object({ id: z.string().uuid() });

export type BuildingStatus = z.infer<typeof buildingStatusSchema>;
export type PublicBuilding = z.infer<typeof publicBuildingSchema>;
export type OwnedBuilding = z.infer<typeof ownedBuildingSchema>;
export type DepositRef = z.infer<typeof depositRefSchema>;
export type BuildingListResponse = z.infer<typeof buildingListResponseSchema>;
export type PublicBuildingListResponse = z.infer<typeof publicBuildingListResponseSchema>;
export type BuildingDetailResponse = z.infer<typeof buildingDetailResponseSchema>;
export type BuildingInventoryResponse = z.infer<typeof buildingInventoryResponseSchema>;
export type ConstructBuildingRequest = z.infer<typeof constructBuildingRequestSchema>;
export type ConstructBuildingResponse = z.infer<typeof constructBuildingResponseSchema>;
export type CollectRequest = z.infer<typeof collectRequestSchema>;
export type CollectAllRequest = z.infer<typeof collectAllRequestSchema>;
export type CollectResponse = z.infer<typeof collectResponseSchema>;
