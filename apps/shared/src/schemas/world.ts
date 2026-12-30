import { z } from 'zod';
import { publicBuildingSchema } from './buildings';
import { clockStateSchema } from './clock';

/**
 * World API contracts (spec 20.2).
 *
 * The tile snapshot is deliberately compact: terrain is sent as indices into
 * a small palette of terrain ids, row-major within the requested bounds,
 * rather than one JSON object per tile. A full 128x128 map is ~210 KB
 * before compression, most of it deposits.
 */

export const worldSummarySchema = z.object({
  id: z.string().uuid(),
  key: z.string(),
  name: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  /** Current game time, for client synchronisation (spec 5.3). */
  clock: clockStateSchema,
});

export const tileBoundsSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

/** Query string for GET /api/world/tiles. All optional; defaults to the whole world. */
export const tileBoundsQuerySchema = z.object({
  x: z.coerce.number().int().nonnegative().optional(),
  y: z.coerce.number().int().nonnegative().optional(),
  width: z.coerce.number().int().positive().optional(),
  height: z.coerce.number().int().positive().optional(),
});

export const depositSchema = z.object({
  resourceId: z.string(),
  abundanceGradeId: z.string(),
});

export const positionedDepositSchema = depositSchema.extend({
  x: z.number().int(),
  y: z.number().int(),
});

export const worldTilesResponseSchema = z.object({
  bounds: tileBoundsSchema,
  /** Distinct terrain ids referenced by `terrain`. */
  terrainPalette: z.array(z.string()),
  /** Palette index per tile, row-major within `bounds`: index = (y - bounds.y) * bounds.width + (x - bounds.x). */
  terrain: z.array(z.number().int()),
  deposits: z.array(positionedDepositSchema),
});

export const tileDetailSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  terrainId: z.string(),
  deposits: z.array(depositSchema),
  building: publicBuildingSchema.nullable(),
});

export const tileCoordinateParamsSchema = z.object({
  x: z.coerce.number().int(),
  y: z.coerce.number().int(),
});

/** Largest area a single tiles request may cover. */
export const MAX_TILE_REQUEST_AREA = 128 * 128;

export type WorldSummary = z.infer<typeof worldSummarySchema>;
export type TileBounds = z.infer<typeof tileBoundsSchema>;
export type Deposit = z.infer<typeof depositSchema>;
export type PositionedDeposit = z.infer<typeof positionedDepositSchema>;
export type WorldTilesResponse = z.infer<typeof worldTilesResponseSchema>;
export type TileDetail = z.infer<typeof tileDetailSchema>;
