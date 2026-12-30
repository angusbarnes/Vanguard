import { z } from 'zod';
import { assetBalancesSchema } from './assets';
import { assetAmountsSchema } from './definitions';

/**
 * Army API contracts (spec 20.6). Positions are in tiles, with decimals; the
 * centre of tile (3, 4) is (3.5, 4.5). All timestamps are game time (ISO 8601).
 */

export const mapPointSchema = z.object({ x: z.number(), y: z.number() });

export const armySchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string().uuid(),
  ownerName: z.string(),
  /** Counts up per player: "Army 3". */
  number: z.number().int().positive(),
  /** Total number of units. */
  size: z.number().int().nonnegative(),
  /** The current journey. A standing army departs and arrives at the same moment. */
  start: mapPointSchema,
  destination: mapPointSchema,
  departureAt: z.string(),
  arrivalAt: z.string(),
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

export const moveArmyRequestSchema = mapPointSchema;

export const armyIdParamsSchema = z.object({ id: z.string().uuid() });

export const armyResponseSchema = z.object({ army: armySchema });

export type Army = z.infer<typeof armySchema>;
export type ArmyListResponse = z.infer<typeof armyListResponseSchema>;
export type UnitHolder = z.infer<typeof unitHolderSchema>;
export type CreateArmyRequest = z.infer<typeof createArmyRequestSchema>;
export type TransferArmyUnitsRequest = z.infer<typeof transferArmyUnitsRequestSchema>;
export type MoveArmyRequest = z.infer<typeof moveArmyRequestSchema>;
export type ArmyResponse = z.infer<typeof armyResponseSchema>;
