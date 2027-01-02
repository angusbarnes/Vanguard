import { z } from 'zod';
import { buyMaterialsSchema } from './market';
import { assetBalancesSchema } from './assets';
import { playerColourSchema } from './auth';
import { assetAmountsSchema, auraStatSchema, definitionIdSchema } from './definitions';
import { visibleTextSchema } from './text';

/** Building API contracts (spec 20.3). All timestamps are game time (ISO 8601). */

export const buildingStatusSchema = z.enum(['under_construction', 'active', 'destroyed']);

export const MAX_BUILDING_NAME_LENGTH = 24;

/** What every player may see about a building. */
export const publicBuildingSchema = z.object({
  id: z.string().uuid(),
  buildingType: z.string(),
  ownerId: z.string().uuid(),
  ownerName: z.string(),
  ownerColour: playerColourSchema,
  x: z.number().int(),
  y: z.number().int(),
  status: buildingStatusSchema,
  /** Capitals and warehouses can be named. */
  name: z.string().nullable(),
  /** In the future while it waits for a builder. */
  constructionStartedAt: z.string(),
  constructionCompletesAt: z.string(),
  /** The definition says how much it has when it is whole. */
  health: z.number().int(),
  /** Since when it has been damaged. */
  damagedAt: z.string().nullable(),
  /** Set once repairs are ordered. In the future while they wait for a builder. */
  repairStartedAt: z.string().nullable(),
  repairCompletesAt: z.string().nullable(),
});

/** Most buildings that GET /api/buildings looks up by id at once. */
export const MAX_BUILDING_IDS = 50;
/** Query string for GET /api/buildings: `ids=a,b` for some of the player's own, or all of them. */
export const ownBuildingsQuerySchema = z.object({
  ids: z
    .string()
    .transform((s) => s.split(','))
    .pipe(z.array(z.string().uuid()).min(1).max(MAX_BUILDING_IDS))
    .optional(),
});

export const depositRefSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  resourceId: definitionIdSchema,
});

/**
 * Production state at the time of the response. `stored` is what the building
 * held at `lastProductionAt`; the client extrapolates from there with the
 * engine's production maths.
 */
export const buildingProductionSchema = z.object({
  assetId: z.string(),
  ratePerHour: z.number(),
  capacity: z.number().int(),
  stored: z.number().int(),
  lastProductionAt: z.string().nullable(),
});

/** What a building is making right now. */
export const buildingJobSchema = z.object({
  id: z.string().uuid(),
  recipeId: z.string(),
  quantity: z.number().int().positive(),
  outputs: assetAmountsSchema,
  startedAt: z.string(),
  completesAt: z.string(),
});

/** What another building of the owner does for this one now (spec 7.6). */
export const boostSchema = z.object({
  stat: auraStatSchema,
  percent: z.number(),
  sourceId: z.string().uuid(),
  sourceType: z.string(),
});

/** What the owner sees. */
export const ownedBuildingSchema = publicBuildingSchema.extend({
  inventoryAccountId: z.string().uuid(),
  deposit: depositRefSchema.extend({ abundanceGradeId: z.string() }).nullable(),
  production: buildingProductionSchema.nullable(),
  /** Everything inside at the time of the response: produced and manufactured goods, and units. */
  contents: assetBalancesSchema,
  /**
   * What was paid to have it built, for what cancelling or taking it down gives
   * back (spec 7.8). Null for one from before this was written down.
   */
  paidCost: assetAmountsSchema.nullable(),
  job: buildingJobSchema.nullable(),
  /** What a building that works continuously is set to make; null for all others. */
  continuousRecipeId: z.string().nullable(),
  /** Whether the units inside attack enemies who come close. */
  defensive: z.boolean(),
  /** For a warehouse: whether it collects from the buildings around it, and supplies them. */
  autoCollect: z.boolean(),
  autoSupply: z.boolean(),
  /** The store it delivers to, and the one it draws from (spec 8.14). Null without such a link. */
  deliverToId: z.string().uuid().nullable(),
  drawFromId: z.string().uuid().nullable(),
  /** For a warehouse: the most it takes of an item. Those that are not listed have no limit. */
  itemLimits: z.record(definitionIdSchema, z.number().int().nonnegative()),
  /** For a warehouse: how much more fits, with room kept for what is on its way. Null for others. */
  freeSpace: z.number().int().nonnegative().nullable(),
  boosts: z.array(boostSchema),
  /** For a building with an upkeep: the time that has been paid for. Null if it never was. */
  supplied: z.object({ from: z.string(), until: z.string() }).nullable(),
  /** People living here; 0 for buildings that nobody lives in. */
  population: z.number().int().nonnegative(),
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
  buy: buyMaterialsSchema.optional(),
});

export const collectRequestSchema = z.object({
  /** Amounts to collect; omit to collect everything. */
  assets: assetAmountsSchema.optional(),
});

export const constructBuildingResponseSchema = z.object({
  building: ownedBuildingSchema,
  balances: assetBalancesSchema,
});

export const collectResponseSchema = z.object({
  /** What came to the main inventory. */
  collected: assetBalancesSchema,
  /** What went to the stores that the buildings deliver to, or that collect from them. */
  delivered: assetBalancesSchema,
  /** What stayed in the buildings because the main inventory has no room for it. */
  leftBehind: assetBalancesSchema,
  /** What stayed in the buildings because their stores have no room for it. */
  undelivered: assetBalancesSchema,
  balances: assetBalancesSchema,
});

export const startJobRequestSchema = z.object({
  recipeId: definitionIdSchema,
  quantity: z.number().int().positive(),
});

/** For buildings that work continuously. Null stops them after the unit in progress. */
export const setRecipeRequestSchema = z.object({ recipeId: definitionIdSchema.nullable() });

/** A command that changed a building and the player's balances. */
export const buildingCommandResponseSchema = z.object({
  buildings: z.array(ownedBuildingSchema),
  balances: assetBalancesSchema,
});

export const setCropRequestSchema = z.object({ cropId: definitionIdSchema });

export const transferUnitsRequestSchema = z.object({
  toBuildingId: z.string().uuid(),
  units: assetAmountsSchema.refine((u) => Object.keys(u).length > 0, 'Choose at least one unit'),
});

export const transferUnitsResponseSchema = z.object({ buildings: z.array(ownedBuildingSchema) });

/** An empty name removes the current one. */
export const nameBuildingRequestSchema = z.object({
  name: visibleTextSchema(MAX_BUILDING_NAME_LENGTH),
});

export const nameBuildingResponseSchema = z.object({ building: publicBuildingSchema });

export const setDefensiveRequestSchema = z.object({ defensive: z.boolean() });

/** The answer to a command that changes the settings of one building. */
export const ownedBuildingResponseSchema = z.object({ building: ownedBuildingSchema });

/** What a warehouse does by itself. Settings that are left out stay as they are. */
export const setLogisticsRequestSchema = z.object({
  autoCollect: z.boolean().optional(),
  autoSupply: z.boolean().optional(),
  /** All limits that there are from now on, by item. */
  itemLimits: z.record(definitionIdSchema, z.number().int().nonnegative()).optional(),
});

/** Which stores a building uses. Null removes a link; those that are left out stay as they are. */
export const setLinksRequestSchema = z.object({
  deliverToId: z.string().uuid().nullable().optional(),
  drawFromId: z.string().uuid().nullable().optional(),
});

/** Goods and trophies, to be moved between stores. */
export const cargoSchema = z.object({
  goods: assetAmountsSchema.default({}),
  trophyIds: z.array(z.string().uuid()).max(100).default([]),
});

/** Puts things from the main inventory into a warehouse, or takes them out. */
export const moveStockRequestSchema = cargoSchema.extend({
  direction: z.enum(['in', 'out']),
});

export const buildingIdParamsSchema = z.object({ id: z.string().uuid() });

export type BuildingStatus = z.infer<typeof buildingStatusSchema>;
export type Boosted = z.infer<typeof boostSchema>;
export type PublicBuilding = z.infer<typeof publicBuildingSchema>;
export type OwnedBuilding = z.infer<typeof ownedBuildingSchema>;
export type DepositRef = z.infer<typeof depositRefSchema>;
export type BuildingJob = z.infer<typeof buildingJobSchema>;
export type StartJobRequest = z.infer<typeof startJobRequestSchema>;
export type SetRecipeRequest = z.infer<typeof setRecipeRequestSchema>;
export type BuildingCommandResponse = z.infer<typeof buildingCommandResponseSchema>;
export type TransferUnitsRequest = z.infer<typeof transferUnitsRequestSchema>;
export type TransferUnitsResponse = z.infer<typeof transferUnitsResponseSchema>;
export type NameBuildingResponse = z.infer<typeof nameBuildingResponseSchema>;
export type OwnedBuildingResponse = z.infer<typeof ownedBuildingResponseSchema>;
export type SetLogisticsRequest = z.infer<typeof setLogisticsRequestSchema>;
export type SetLinksRequest = z.infer<typeof setLinksRequestSchema>;
export type Cargo = z.infer<typeof cargoSchema>;
export type MoveStockRequest = z.input<typeof moveStockRequestSchema>;
export type BuildingListResponse = z.infer<typeof buildingListResponseSchema>;
export type PublicBuildingListResponse = z.infer<typeof publicBuildingListResponseSchema>;
export type BuildingDetailResponse = z.infer<typeof buildingDetailResponseSchema>;
export type BuildingInventoryResponse = z.infer<typeof buildingInventoryResponseSchema>;
export type ConstructBuildingRequest = z.infer<typeof constructBuildingRequestSchema>;
export type ConstructBuildingResponse = z.infer<typeof constructBuildingResponseSchema>;
export type CollectRequest = z.infer<typeof collectRequestSchema>;
export type CollectResponse = z.infer<typeof collectResponseSchema>;

/** What cancelling a construction, or taking a building down, brought back. */
export const removalResponseSchema = z.object({
  goods: assetBalancesSchema,
  coins: z.number().int().nonnegative(),
  balances: assetBalancesSchema,
});
export type RemovalResponse = z.infer<typeof removalResponseSchema>;
