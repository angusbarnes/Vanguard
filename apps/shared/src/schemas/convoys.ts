import { z } from 'zod';
import { mapPointSchema } from './armies';
import { assetBalancesSchema, uniqueAssetSchema } from './assets';
import { playerColourSchema } from './auth';
import { cargoSchema } from './buildings';
import { definitionIdSchema } from './definitions';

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
  /** Where it is going now. Short of its store if `stranded`. */
  destination: mapPointSchema,
  /** Where it turns on the way, in order. Left out when it goes straight. */
  via: z.array(mapPointSchema).optional(),
  /** There is no way over land: it stops at `destination`, and looks again later. */
  stranded: z.boolean(),
  departureAt: z.string(),
  arrivalAt: z.string(),
  /** Nobody can raid it before this moment. */
  raidableFrom: z.string(),
  /** How many goods and trophies it carries. */
  size: z.number().int().nonnegative(),
  /** For the owner only; null for everybody else. */
  kind: convoyKindSchema.nullable(),
  toBuildingId: z.string().uuid().nullable(),
  /** The schedule that it belongs to, if any. */
  scheduleId: z.string().uuid().nullable(),
  goods: assetBalancesSchema.nullable(),
  trophies: z.array(uniqueAssetSchema.omit({ buildingId: true })).nullable(),
});

/** What came of the last time that a schedule was due. */
export const scheduleOutcomeSchema = z.enum([
  'sent',
  'on_the_road',
  'nothing',
  'no_room',
  'damaged',
  'awaiting_escort',
  'no_way',
]);

/** What a player decides about convoys that leave by themselves (spec 8.15). */
export const convoyScheduleRequestSchema = z.object({
  fromBuildingId: z.string().uuid(),
  toBuildingId: z.string().uuid(),
  /** By item: how much goes each time, and how much always stays behind. */
  goods: z
    .record(
      definitionIdSchema,
      z.object({
        amount: z.number().int().positive(),
        keep: z.number().int().nonnegative().default(0),
      }),
    )
    .refine((g) => Object.keys(g).length > 0, 'Choose something to send'),
  /** Game minutes from one departure to the next. */
  intervalMinutes: z.number().int().positive(),
  paused: z.boolean().default(false),
  /** An army that goes along every time. */
  escortArmyId: z.string().uuid().nullable().default(null),
});

export const convoyScheduleSchema = z.object({
  ...convoyScheduleRequestSchema.shape,
  id: z.string().uuid(),
  /** Null while it is paused. */
  nextDepartureAt: z.string().nullable(),
  /** Null until it was due once. */
  lastOutcome: scheduleOutcomeSchema.nullable(),
});

export const convoyScheduleParamsSchema = z.object({ id: z.string().uuid() });

export const convoyListResponseSchema = z.object({
  convoys: z.array(convoySchema),
  schedules: z.array(convoyScheduleSchema),
  /** How many the player can have. Each schedule counts as one, whether or not it is on the road. */
  limit: z.number().int().positive(),
});
export const convoyScheduleResponseSchema = z.object({ schedule: convoyScheduleSchema });
export const convoyResponseSchema = z.object({ convoy: convoySchema });

/** Asks how a convoy would get from one store to another. */
export const convoyRouteQuerySchema = z.object({
  fromBuildingId: z.string().uuid(),
  toBuildingId: z.string().uuid(),
});
export const convoyRouteResponseSchema = z.object({
  /** From the first store on, through where it turns, to where it ends. */
  points: z.array(mapPointSchema),
  /** In tiles. */
  distance: z.number().nonnegative(),
  /** False if there is no way over land to the second store. */
  reaches: z.boolean(),
});

/** Sends goods from one store to another: warehouses, or a capital for the main inventory. */
export const sendConvoyRequestSchema = cargoSchema.extend({
  fromBuildingId: z.string().uuid(),
  toBuildingId: z.string().uuid(),
  /** An army that stands at the first store, and goes along to protect it. */
  escortArmyId: z.string().uuid().optional(),
});

/** Sends an army after a convoy. */
export const raidConvoyRequestSchema = z.object({ convoyId: z.string().uuid() });

/** Sends an army to a convoy of its owner, to stay with it. */
export const escortConvoyRequestSchema = z.object({ convoyId: z.string().uuid() });

/** Whether an army raids every convoy of others that comes close. */
export const setRaidingRequestSchema = z.object({ raiding: z.boolean() });

export type ConvoyKind = z.infer<typeof convoyKindSchema>;
export type Convoy = z.infer<typeof convoySchema>;
export type ScheduleOutcome = z.infer<typeof scheduleOutcomeSchema>;
export type ConvoySchedule = z.output<typeof convoyScheduleSchema>;
export type ConvoyScheduleRequest = z.input<typeof convoyScheduleRequestSchema>;
export type ConvoyScheduleResponse = z.infer<typeof convoyScheduleResponseSchema>;
export type ConvoyListResponse = z.infer<typeof convoyListResponseSchema>;
export type ConvoyResponse = z.infer<typeof convoyResponseSchema>;
export type ConvoyRouteResponse = z.infer<typeof convoyRouteResponseSchema>;
export type SendConvoyRequest = z.input<typeof sendConvoyRequestSchema>;
