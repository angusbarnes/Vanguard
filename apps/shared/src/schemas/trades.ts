import { z } from 'zod';
import { assetBalancesSchema, trophyPropertiesSchema } from './assets';
import { playerColourSchema } from './auth';
import { assetAmountsSchema, definitionIdSchema } from './definitions';

/** Trading API contracts (spec 20.5). All timestamps are game time (ISO 8601). */

export const tradeStatusSchema = z.enum([
  'open',
  'accepted',
  'declined',
  'cancelled',
  'expired',
  'void',
]);

const idList = z.array(z.string().uuid()).max(20).default([]);

/** Units taken out of one of the player's buildings. */
export const unitSourceSchema = z.object({
  buildingId: z.string().uuid(),
  units: assetAmountsSchema,
});

/**
 * Stores of the player's own: a warehouse, or a capital for the main inventory,
 * which is also what is used without a choice.
 */
const storeChoice = {
  /** Where the goods that the player gives are taken from. */
  goodsFrom: z.string().uuid().optional(),
  /** Where the goods and trophies that the player gets are sent to. */
  goodsTo: z.string().uuid().optional(),
};

export const createTradeRequestSchema = z.object({
  /** Left out for an open listing, which anyone can accept. */
  toPlayerId: z.string().uuid().optional(),
  ...storeChoice,
  /** Game hours the offer stays open. */
  hours: z.number().int().positive().optional(),
  offer: z
    .object({
      goods: assetAmountsSchema.default({}),
      units: z.array(unitSourceSchema).max(20).default([]),
      buildingIds: idList,
      trophyIds: idList,
    })
    .prefault({}),
  request: z
    .object({
      goods: assetAmountsSchema.default({}),
      /** By type: the other player chooses where they come from. */
      units: assetAmountsSchema.default({}),
      buildingIds: idList,
    })
    .prefault({}),
  /** The own garrison that units asked for are to march to. */
  receiveAt: z.string().uuid().optional(),
});

export const acceptTradeRequestSchema = z.object({
  ...storeChoice,
  /** Where the units asked for are taken from. */
  unitsFrom: z.array(unitSourceSchema).max(20).default([]),
  /** The own garrison that units offered are to march to. */
  receiveAt: z.string().uuid().optional(),
});

export const tradePartySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  colour: playerColourSchema,
});

export const tradeBuildingSchema = z.object({
  id: z.string().uuid(),
  buildingType: z.string(),
  name: z.string().nullable(),
  x: z.number().int(),
  y: z.number().int(),
});

export const tradeTrophySchema = z.object({
  instanceId: z.string().uuid(),
  assetId: z.string(),
  properties: trophyPropertiesSchema,
});

export const tradeSideSchema = z.object({
  goods: assetBalancesSchema,
  units: assetBalancesSchema,
  buildings: z.array(tradeBuildingSchema),
  trophies: z.array(tradeTrophySchema),
});

export const tradeSchema = z.object({
  id: z.string().uuid(),
  status: tradeStatusSchema,
  seller: tradePartySchema,
  /** Null for an open listing that nobody has accepted. */
  recipient: tradePartySchema.nullable(),
  /** The seller's stores that the goods leave from and go to; null for the main inventory. */
  goodsFrom: tradeBuildingSchema.nullable(),
  goodsTo: tradeBuildingSchema.nullable(),
  offered: tradeSideSchema,
  requested: tradeSideSchema,
  createdAt: z.string(),
  /** Real time, unlike the other dates here, which are game time (spec 5.6). */
  expiresAt: z.string(),
  closedAt: z.string().nullable(),
  closedReason: z.string().nullable(),
});

export const tradeListResponseSchema = z.object({ trades: z.array(tradeSchema) });
export const tradeResponseSchema = z.object({ trade: tradeSchema });

/** Another player, to trade with. */
export const playerSummarySchema = tradePartySchema.extend({
  /** Whether they have a working trading post, without which they cannot accept. */
  canTrade: z.boolean(),
});
export const playerListResponseSchema = z.object({ players: z.array(playerSummarySchema) });

/**
 * A standing order of a trading post (spec 10.7). It posts an offer that anyone
 * can accept; for a commodity the market may fill it as well.
 */
export const createTradeOrderRequestSchema = z.object({
  buildingId: z.string().uuid(),
  side: z.enum(['buy', 'sell']),
  assetId: definitionIdSchema,
  quantity: z.number().int().positive().max(1_000_000_000),
  /** Coins for all of it: the most to pay, or the least to accept. */
  price: z.number().int().positive().max(1_000_000_000),
  /** Real hours from one posting to the next; left out for an order that is posted once. */
  repeatHours: z.number().int().min(1).max(720).optional(),
});

export const tradeOrderSchema = z.object({
  id: z.string().uuid(),
  buildingId: z.string().uuid(),
  side: z.enum(['buy', 'sell']),
  assetId: definitionIdSchema,
  quantity: z.number().int(),
  price: z.number().int(),
  repeatHours: z.number().int().nullable(),
  /** Real time; null for an order that is posted once. */
  nextPostAt: z.string().nullable(),
  /** Whether its offer is open now. */
  listed: z.boolean(),
  /** Why it was not posted when it was last due. */
  problem: z.string().nullable(),
});
export const tradeOrderListResponseSchema = z.object({ orders: z.array(tradeOrderSchema) });

export type CreateTradeOrderRequest = z.infer<typeof createTradeOrderRequestSchema>;
export type TradeOrder = z.infer<typeof tradeOrderSchema>;
export type TradeOrderListResponse = z.infer<typeof tradeOrderListResponseSchema>;

export const tradeIdParamsSchema = z.object({ id: z.string().uuid() });

export type TradeStatus = z.infer<typeof tradeStatusSchema>;
export type UnitSource = z.infer<typeof unitSourceSchema>;
export type CreateTradeRequest = z.input<typeof createTradeRequestSchema>;
export type AcceptTradeRequest = z.input<typeof acceptTradeRequestSchema>;
export type TradeParty = z.infer<typeof tradePartySchema>;
export type TradeBuilding = z.infer<typeof tradeBuildingSchema>;
export type TradeTrophy = z.infer<typeof tradeTrophySchema>;
export type TradeSideView = z.infer<typeof tradeSideSchema>;
export type Trade = z.infer<typeof tradeSchema>;
export type TradeListResponse = z.infer<typeof tradeListResponseSchema>;
export type TradeResponse = z.infer<typeof tradeResponseSchema>;
export type PlayerSummary = z.infer<typeof playerSummarySchema>;
export type PlayerListResponse = z.infer<typeof playerListResponseSchema>;
