import { z } from 'zod';
import { assetBalancesSchema } from './assets';
import { playerColourSchema } from './auth';
import { assetAmountsSchema } from './definitions';
import { visibleTextSchema } from './text';

/** How an army behaves in battle (spec 14.12). */
export const armyStanceSchema = z.enum(['standard', 'assault', 'hold']);

/** What an army's guns fire at (spec 14.10). */
export const bombardmentTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('building'), id: z.string().uuid() }),
  z.object({ kind: z.literal('army'), id: z.string().uuid() }),
  z.object({
    kind: z.literal('battle'),
    id: z.string().uuid(),
    side: z.union([z.literal(1), z.literal(2)]),
  }),
]);

/** What armies use up (spec 14.9). */
export const suppliesSchema = z.object({
  ammunition: z.number().int().nonnegative(),
  fuel: z.number().int().nonnegative(),
  shells: z.number().int().nonnegative(),
});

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
  /** Where it turns on the way, as when it goes along with a convoy. */
  via: z.array(mapPointSchema).optional(),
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
  /** The rest is for the owner only as well, and null for everybody else. */
  stance: armyStanceSchema.nullable(),
  /** Damage by unit type that has not yet cost a unit, as it has healed by now. */
  wounds: z.record(z.string(), z.number().nonnegative()).nullable(),
  /** What it carries, and what it can carry. */
  supplies: z.object({ carried: suppliesSchema, capacity: suppliesSchema }).nullable(),
  /** What its guns are ordered to fire at. */
  bombarding: bombardmentTargetSchema.nullable(),
  /** When it has stood long enough to be dug in. Null while it is in a battle. */
  dugInAt: z.string().nullable(),
  /**
   * Set while it delivers traded units: the player whose forces leave it alone,
   * until it arrives or is given another order (spec 10.5).
   */
  safeConductFrom: z.string().uuid().nullable(),
  /** The convoy it is sent to raid, and whether it raids all that come close. */
  raidingConvoyId: z.string().uuid().nullable(),
  raiding: z.boolean().nullable(),
  /** The convoy of its owner that it protects. */
  escortingConvoyId: z.string().uuid().nullable(),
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

export const setArmyStanceRequestSchema = z.object({ stance: armyStanceSchema });

export const bombardArmyRequestSchema = z.object({ target: bombardmentTargetSchema });

/** In a battle, moving means retreating. */
export const moveArmyRequestSchema = mapPointSchema;

/**
 * Asks how far the player's armies would have to march to a place. `range` is how
 * close they have to get, and `onLand` is set where they have to end on ground
 * that they can cross, and not at a building or a battle.
 */
export const armyRouteQuerySchema = z.object({
  x: z.coerce.number().nonnegative(),
  y: z.coerce.number().nonnegative(),
  range: z.coerce.number().nonnegative().default(0),
  onLand: z.enum(['true', 'false']).transform((v) => v === 'true'),
});
export const armyRouteResponseSchema = z.object({
  routes: z.array(
    z.object({
      armyId: z.string().uuid(),
      /** In tiles. */
      distance: z.number().nonnegative(),
      /** False if there is no way over land so far. */
      reaches: z.boolean(),
    }),
  ),
});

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
export type ArmyStance = z.infer<typeof armyStanceSchema>;
export type BombardmentTarget = z.infer<typeof bombardmentTargetSchema>;
export type Supplies = z.infer<typeof suppliesSchema>;
export type ArmyRouteResponse = z.infer<typeof armyRouteResponseSchema>;
export type ArmyListResponse = z.infer<typeof armyListResponseSchema>;
export type UnitHolder = z.infer<typeof unitHolderSchema>;
export type CreateArmyRequest = z.infer<typeof createArmyRequestSchema>;
export type TransferArmyUnitsRequest = z.infer<typeof transferArmyUnitsRequestSchema>;
export type NameArmyRequest = z.infer<typeof nameArmyRequestSchema>;
export type MoveArmyRequest = z.infer<typeof moveArmyRequestSchema>;
export type PursueArmyRequest = z.infer<typeof pursueArmyRequestSchema>;
export type StationArmyResponse = z.infer<typeof stationArmyResponseSchema>;
export type ArmyResponse = z.infer<typeof armyResponseSchema>;
