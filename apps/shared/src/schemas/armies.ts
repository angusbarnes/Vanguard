import { z } from 'zod';
import { assetBalancesSchema } from './assets';
import { playerColourSchema } from './auth';
import { assetAmountsSchema } from './definitions';
import { visibleTextSchema } from './text';

export const MAX_ARMY_NAME_LENGTH = 32;

/**
 * Army API contracts (spec 20.6). Positions are in tiles, with decimals; the
 * centre of tile (3, 4) is (3.5, 4.5). All timestamps are game time (ISO 8601).
 */

export const mapPointSchema = z.object({ x: z.number(), y: z.number() });

export const armySchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string().uuid(),
  ownerName: z.string(),
  ownerColour: playerColourSchema,
  /** For example "75th Battalion". Not necessarily unique. */
  name: z.string(),
  /** Total number of units. */
  size: z.number().int().nonnegative(),
  /** The current journey. A standing army departs and arrives at the same moment. */
  start: mapPointSchema,
  destination: mapPointSchema,
  departureAt: z.string(),
  arrivalAt: z.string(),
  /** The battle it is in. An army that moves while in a battle is retreating. */
  battleId: z.string().uuid().nullable(),
  /** It cannot be drawn into a battle before this moment. */
  engageableFrom: z.string(),
  /** Orders, for the owner only: the army it is after, or the battle it was sent to. */
  pursuingArmyId: z.string().uuid().nullable(),
  joiningBattleId: z.string().uuid().nullable(),
  /** For the owner only: the building it is sent to, to go inside or to attack it. */
  target: z
    .object({ buildingId: z.string().uuid(), order: z.enum(['station', 'attack']) })
    .nullable(),
  /** The building it is attacking right now. Everyone can see that. */
  attackingBuildingId: z.string().uuid().nullable(),
  /** Composition, for the owner only; null for everybody else. */
  units: assetBalancesSchema.nullable(),
});

export const armyListResponseSchema = z.object({ armies: z.array(armySchema) });

/** Something that holds units: a building or an army. */
export const unitHolderSchema = z.object({
  type: z.enum(['building', 'army']),
  id: z.string().uuid(),
});

const chosenUnitsSchema = assetAmountsSchema.refine(
  (u) => Object.keys(u).length > 0,
  'Choose at least one unit',
);

/** Deploys units from a garrison, or splits them off an army. */
export const createArmyRequestSchema = z.object({
  from: unitHolderSchema,
  units: chosenUnitsSchema,
});

/** Reinforces, merges or stations. */
export const transferArmyUnitsRequestSchema = z
  .object({ from: unitHolderSchema, to: unitHolderSchema, units: chosenUnitsSchema })
  .refine(
    ({ from, to }) => from.type === 'army' || to.type === 'army',
    'Units travel between buildings as an army',
  )
  .refine(({ from, to }) => from.id !== to.id, 'Choose two different places');

/** In a battle, moving means retreating. */
export const moveArmyRequestSchema = mapPointSchema;

/** An empty name asks for a new random one. */
export const nameArmyRequestSchema = z.object({ name: visibleTextSchema(MAX_ARMY_NAME_LENGTH) });

export const pursueArmyRequestSchema = z.object({ targetArmyId: z.string().uuid() });

/** The building to go into, or to attack. */
export const buildingOrderRequestSchema = z.object({ buildingId: z.string().uuid() });

export const armyIdParamsSchema = z.object({ id: z.string().uuid() });

export const armyResponseSchema = z.object({ army: armySchema });

/** Null if the army is inside already, and no longer exists. */
export const stationArmyResponseSchema = z.object({ army: armySchema.nullable() });

export type Army = z.infer<typeof armySchema>;
export type ArmyListResponse = z.infer<typeof armyListResponseSchema>;
export type UnitHolder = z.infer<typeof unitHolderSchema>;
export type CreateArmyRequest = z.infer<typeof createArmyRequestSchema>;
export type TransferArmyUnitsRequest = z.infer<typeof transferArmyUnitsRequestSchema>;
export type NameArmyRequest = z.infer<typeof nameArmyRequestSchema>;
export type MoveArmyRequest = z.infer<typeof moveArmyRequestSchema>;
export type PursueArmyRequest = z.infer<typeof pursueArmyRequestSchema>;
export type StationArmyResponse = z.infer<typeof stationArmyResponseSchema>;
export type ArmyResponse = z.infer<typeof armyResponseSchema>;
