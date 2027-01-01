import { z } from 'zod';
import { armyStanceSchema, mapPointSchema, suppliesSchema } from './armies';
import { assetBalancesSchema } from './assets';
import { playerColourSchema } from './auth';

/** Battle API contracts (spec 20.7). All timestamps are game time (ISO 8601). */

export const battleSideSchema = z.union([z.literal(1), z.literal(2)]);

export const battleArmySchema = z.object({
  armyId: z.string().uuid(),
  name: z.string(),
  ownerId: z.string().uuid(),
  ownerName: z.string(),
  ownerColour: playerColourSchema,
  side: battleSideSchema,
  status: z.enum(['fighting', 'retreating', 'retreated', 'destroyed', 'survived']),
  joinedAt: z.string(),
  leftAt: z.string().nullable(),
  /** Units it brought in, and units left (when it left the battle, if it did). */
  initialSize: z.number().int(),
  size: z.number().int(),
  /** Composition; only for players who took part. */
  units: assetBalancesSchema.nullable(),
  losses: assetBalancesSchema.nullable(),
});

export const battleSchema = z.object({
  id: z.string().uuid(),
  /** Random, for example "War of Berries". Not necessarily unique. */
  name: z.string(),
  location: mapPointSchema,
  startedAt: z.string(),
  completedAt: z.string().nullable(),
  /** Null when completed. */
  nextRoundAt: z.string().nullable(),
  /** Rounds fought so far. */
  round: z.number().int(),
  /** Null while it lasts, and when nobody was left. */
  winner: battleSideSchema.nullable(),
  armies: z.array(battleArmySchema),
  /** The player has cleared its grave from their map. */
  honored: z.boolean(),
});

/** What an army fought with and against in one round (spec 14.11). */
export const battleConditionsSchema = z.object({
  terrain: z.string().optional(),
  dugIn: z.boolean().optional(),
  stance: armyStanceSchema.optional(),
  /** Percent less damage from buildings close by, and near an own capital. */
  cover: z.number().optional(),
  capital: z.number().optional(),
  /** The part of its ammunition, fuel and shells it had; for the own armies only. */
  supply: suppliesSchema
    .extend({ ammunition: z.number(), fuel: z.number(), shells: z.number() })
    .nullable(),
});

export const battleRoundSchema = z.object({
  /** By army id; only for players who took part. */
  conditions: z.record(z.string(), battleConditionsSchema).nullable(),
  round: z.number().int(),
  at: z.string(),
  /** Units lost by, and left on, side 1 and side 2. */
  lost: z.tuple([z.number().int(), z.number().int()]),
  left: z.tuple([z.number().int(), z.number().int()]),
});

/** Battles in progress, then finished ones, newest first: the latest of anyone and the player's own. */
export const battleListResponseSchema = z.object({ battles: z.array(battleSchema) });

export const battleDetailResponseSchema = z.object({
  battle: battleSchema,
  rounds: z.array(battleRoundSchema),
});

export const battleIdParamsSchema = z.object({ id: z.string().uuid() });

/** Most battles that GET /api/battles looks up by id at once. */
export const MAX_BATTLE_IDS = 50;
/** Query string for GET /api/battles: `ids=a,b` for some battles, or what the player may want to see. */
export const battlesQuerySchema = z.object({
  ids: z
    .string()
    .transform((s) => s.split(','))
    .pipe(z.array(z.string().uuid()).min(1).max(MAX_BATTLE_IDS))
    .optional(),
});

export const joinBattleRequestSchema = z.object({
  armyId: z.string().uuid(),
  side: battleSideSchema,
});

export type BattleSide = z.infer<typeof battleSideSchema>;
export type BattleArmy = z.infer<typeof battleArmySchema>;
export type Battle = z.infer<typeof battleSchema>;
export type BattleConditions = z.infer<typeof battleConditionsSchema>;
export type BattleRound = z.infer<typeof battleRoundSchema>;
export type BattleListResponse = z.infer<typeof battleListResponseSchema>;
export type BattleDetailResponse = z.infer<typeof battleDetailResponseSchema>;
export type JoinBattleRequest = z.infer<typeof joinBattleRequestSchema>;
