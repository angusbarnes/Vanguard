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

/** Query string for GET /api/world/buildings: an area, or what one player has. */
export const worldBuildingsQuerySchema = tileBoundsQuerySchema.extend({
  owner: z.string().uuid().optional(),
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

/**
 * Terrain and deposits are sent in square chunks of this many tiles a side
 * (spec 6.7). Chunk (cx, cy) starts at tile (cx * size, cy * size); those at the
 * right and bottom edges may be smaller.
 */
export const CHUNK_SIZE = 32;
export const MAX_CHUNKS_PER_REQUEST = 16;

const chunkPosition = z.string().regex(/^\d{1,5}\.\d{1,5}$/, 'Use x.y, such as 3.4');
/** Query string for GET /api/world/chunks: `at=0.0,1.0,2.0`. */
export const chunksQuerySchema = z.object({
  at: z
    .string()
    .transform((s) => s.split(','))
    .pipe(z.array(chunkPosition).min(1).max(MAX_CHUNKS_PER_REQUEST))
    .transform((all) =>
      all.map((s) => {
        const [x = 0, y = 0] = s.split('.').map(Number);
        return { x, y };
      }),
    ),
});

export const worldChunksResponseSchema = z.object({ chunks: z.array(worldTilesResponseSchema) });

/**
 * The whole world in low resolution, for the zoomed-out map: one sample for
 * every `step` x `step` tiles, without deposits.
 */
export const worldOverviewSchema = z.object({
  step: z.number().int().positive(),
  /** In samples. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  terrainPalette: z.array(z.string()),
  /** One base-36 digit per sample, row by row: an index into the palette. */
  terrain: z.string(),
});
/** An overview has at most this many samples a side. */
export const OVERVIEW_MAX_SIDE = 256;

export type WorldSummary = z.infer<typeof worldSummarySchema>;
export type TileBounds = z.infer<typeof tileBoundsSchema>;
export type Deposit = z.infer<typeof depositSchema>;
export type PositionedDeposit = z.infer<typeof positionedDepositSchema>;
export type WorldTilesResponse = z.infer<typeof worldTilesResponseSchema>;
export type WorldChunksResponse = z.infer<typeof worldChunksResponseSchema>;
export type WorldOverview = z.infer<typeof worldOverviewSchema>;
export type TileDetail = z.infer<typeof tileDetailSchema>;
