import { z } from 'zod';
import type { DefinitionRegistry } from '../definitions/registry';
import { validateWorldMap, type ResourceDeposit, type WorldMap } from './map';

/**
 * Tiled map import/export (spec 6.1, Milestone 2).
 *
 * Supported subset of the Tiled JSON format (.tmj / .tsj):
 * - Orthogonal, finite maps.
 * - A tile layer named `terrain` stored as CSV/array data (Tiled: Map >
 *   Map Properties > Tile Layer Format = CSV). Each tile's terrain is read
 *   from the custom string property `terrain` on the tileset tile, so artists
 *   can use any tileset image as long as tiles carry the property.
 * - An optional object layer named `resources`. Each object (point,
 *   rectangle or tile object) marks one deposit on the tile under its centre,
 *   with custom properties `resource` (resource id) and `abundance` (grade id).
 * - Embedded or external tilesets (external ones are supplied through the
 *   `resolveTileset` callback, so this module stays free of file IO).
 *
 * Tile flip/rotation flags in gids are ignored.
 */

const propertySchema = z.object({ name: z.string(), value: z.unknown() }).passthrough();

const tilesetTileSchema = z
  .object({ id: z.number().int(), properties: z.array(propertySchema).optional() })
  .passthrough();

const embeddedTilesetSchema = z
  .object({
    name: z.string().optional(),
    tiles: z.array(tilesetTileSchema).optional(),
  })
  .passthrough();

const tilesetRefSchema = z
  .object({ firstgid: z.number().int().positive(), source: z.string().optional() })
  .passthrough();

const tileLayerSchema = z
  .object({
    type: z.literal('tilelayer'),
    name: z.string(),
    width: z.number().int(),
    height: z.number().int(),
    data: z.union([z.array(z.number()), z.string()]).optional(),
    encoding: z.string().optional(),
    chunks: z.unknown().optional(),
  })
  .passthrough();

const objectSchema = z
  .object({
    id: z.number().int(),
    x: z.number(),
    y: z.number(),
    width: z.number().optional(),
    height: z.number().optional(),
    point: z.boolean().optional(),
    gid: z.number().optional(),
    properties: z.array(propertySchema).optional(),
  })
  .passthrough();

const objectLayerSchema = z
  .object({ type: z.literal('objectgroup'), name: z.string(), objects: z.array(objectSchema) })
  .passthrough();

const anyLayerSchema = z.object({ type: z.string(), name: z.string() }).passthrough();

const tiledMapSchema = z
  .object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    tilewidth: z.number().positive(),
    tileheight: z.number().positive(),
    orientation: z.string().optional(),
    infinite: z.boolean().optional(),
    layers: z.array(anyLayerSchema),
    tilesets: z.array(tilesetRefSchema),
  })
  .passthrough();

export const TERRAIN_LAYER_NAME = 'terrain';
export const RESOURCE_LAYER_NAME = 'resources';
export const TERRAIN_PROPERTY = 'terrain';

export class TiledImportError extends Error {
  constructor(public readonly issues: string[]) {
    super(
      `Cannot import Tiled map:\n- ${issues.slice(0, 20).join('\n- ')}${issues.length > 20 ? `\n- ...and ${issues.length - 20} more` : ''}`,
    );
    this.name = 'TiledImportError';
  }
}

/** Tiled stores flip/rotation flags in the top 4 bits of a gid. */
const GID_MASK = 0x0fffffff;

/**
 * Converts a Tiled map into a validated WorldMap.
 * @param resolveTileset returns the parsed JSON of an external tileset file.
 */
export function parseTiledMap(
  input: unknown,
  resolveTileset: (source: string) => unknown,
  registry: DefinitionRegistry,
): WorldMap {
  const parsed = tiledMapSchema.safeParse(input);
  if (!parsed.success) {
    throw new TiledImportError([`not a Tiled JSON map: ${parsed.error.message}`]);
  }
  const tiled = parsed.data;
  const issues: string[] = [];

  if (tiled.infinite) issues.push('infinite maps are not supported; use a fixed-size map');
  if (tiled.orientation && tiled.orientation !== 'orthogonal') {
    issues.push(`only orthogonal maps are supported (got ${tiled.orientation})`);
  }

  const terrainByGid = buildTerrainLookup(tiled.tilesets, resolveTileset, issues);

  // --- Terrain layer ---
  const terrainLayers = tiled.layers.filter((l) => l.name === TERRAIN_LAYER_NAME);
  const terrain: string[] = [];
  if (terrainLayers.length !== 1) {
    issues.push(
      `expected exactly one layer named "${TERRAIN_LAYER_NAME}" (found ${terrainLayers.length})`,
    );
  } else {
    const layer = tileLayerSchema.safeParse(terrainLayers[0]);
    if (!layer.success) {
      issues.push(`layer "${TERRAIN_LAYER_NAME}" must be a tile layer`);
    } else if (
      !Array.isArray(layer.data.data) ||
      (layer.data.encoding && layer.data.encoding !== 'csv')
    ) {
      issues.push(
        `layer "${TERRAIN_LAYER_NAME}" must use CSV tile data (Tiled: Map Properties > Tile Layer Format > CSV)`,
      );
    } else if (layer.data.width !== tiled.width || layer.data.height !== tiled.height) {
      issues.push(`layer "${TERRAIN_LAYER_NAME}" must be the same size as the map`);
    } else {
      layer.data.data.forEach((rawGid, i) => {
        const gid = rawGid & GID_MASK;
        const terrainId = terrainByGid(gid);
        const at = `(${i % tiled.width}, ${Math.floor(i / tiled.width)})`;
        if (gid === 0) issues.push(`tile ${at} is empty; every tile needs terrain`);
        else if (!terrainId)
          issues.push(
            `tile ${at} uses tile gid ${gid}, which has no "${TERRAIN_PROPERTY}" property`,
          );
        terrain.push(terrainId ?? '');
      });
    }
  }

  // --- Resource layer (optional) ---
  const deposits: ResourceDeposit[] = [];
  for (const raw of tiled.layers.filter((l) => l.name === RESOURCE_LAYER_NAME)) {
    const layer = objectLayerSchema.safeParse(raw);
    if (!layer.success) {
      issues.push(`layer "${RESOURCE_LAYER_NAME}" must be an object layer`);
      continue;
    }
    for (const obj of layer.data.objects) {
      const resourceId = stringProperty(obj.properties, 'resource');
      const abundanceGradeId = stringProperty(obj.properties, 'abundance');
      if (!resourceId || !abundanceGradeId) {
        issues.push(
          `resource object #${obj.id} needs string properties "resource" and "abundance"`,
        );
        continue;
      }
      const w = obj.width ?? 0;
      const h = obj.height ?? 0;
      // Tile objects are anchored bottom-left; others top-left. Use the centre.
      const cx = obj.x + w / 2;
      const cy = obj.gid ? obj.y - h / 2 : obj.y + h / 2;
      deposits.push({
        x: Math.floor(cx / tiled.tilewidth),
        y: Math.floor(cy / tiled.tileheight),
        resourceId,
        abundanceGradeId,
      });
    }
  }

  if (issues.length > 0) throw new TiledImportError(issues);

  const map: WorldMap = { width: tiled.width, height: tiled.height, terrain, deposits };
  const validation = validateWorldMap(map, registry);
  if (validation.length > 0) throw new TiledImportError(validation);
  return map;
}

function buildTerrainLookup(
  refs: z.infer<typeof tilesetRefSchema>[],
  resolveTileset: (source: string) => unknown,
  issues: string[],
): (gid: number) => string | undefined {
  const ranges: { firstgid: number; terrainByLocalId: Map<number, string> }[] = [];
  for (const ref of refs) {
    let raw: unknown = ref;
    if (ref.source) {
      try {
        raw = resolveTileset(ref.source);
      } catch (error) {
        issues.push(`cannot load tileset "${ref.source}": ${(error as Error).message}`);
        continue;
      }
    }
    const tileset = embeddedTilesetSchema.safeParse(raw);
    if (!tileset.success) {
      issues.push(`tileset (firstgid ${ref.firstgid}) is not a valid Tiled tileset`);
      continue;
    }
    const terrainByLocalId = new Map<number, string>();
    for (const tile of tileset.data.tiles ?? []) {
      const terrainId = stringProperty(tile.properties, TERRAIN_PROPERTY);
      if (terrainId) terrainByLocalId.set(tile.id, terrainId);
    }
    ranges.push({ firstgid: ref.firstgid, terrainByLocalId });
  }
  ranges.sort((a, b) => b.firstgid - a.firstgid);

  return (gid) => {
    const range = ranges.find((r) => gid >= r.firstgid);
    return range?.terrainByLocalId.get(gid - range.firstgid);
  };
}

function stringProperty(
  properties: z.infer<typeof propertySchema>[] | undefined,
  name: string,
): string | undefined {
  const value = properties?.find((p) => p.name === name)?.value;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

// ---------------------------------------------------------------------------
// Export (used by the map generator so generated maps can be edited in Tiled)
// ---------------------------------------------------------------------------

export interface TiledExportOptions {
  tileWidth: number;
  tileHeight: number;
  /** Path of the external tileset, relative to the map file. */
  tilesetSource: string;
  /** Local tile id within the tileset for each terrain id. */
  terrainTileIds: Record<string, number>;
  /** Optional map-level properties written for reference (e.g. generator seed). */
  properties?: Record<string, string | number>;
}

export function toTiledMap(map: WorldMap, options: TiledExportOptions): Record<string, unknown> {
  const firstgid = 1;
  const data = map.terrain.map((terrainId) => {
    const localId = options.terrainTileIds[terrainId];
    if (localId === undefined) throw new Error(`no tileset tile for terrain "${terrainId}"`);
    return firstgid + localId;
  });

  const objects = map.deposits.map((d, i) => ({
    id: i + 1,
    name: `${d.resourceId} (${d.abundanceGradeId})`,
    type: 'deposit',
    x: d.x * options.tileWidth + options.tileWidth / 2,
    y: d.y * options.tileHeight + options.tileHeight / 2,
    width: 0,
    height: 0,
    rotation: 0,
    point: true,
    visible: true,
    properties: [
      { name: 'resource', type: 'string', value: d.resourceId },
      { name: 'abundance', type: 'string', value: d.abundanceGradeId },
    ],
  }));

  return {
    type: 'map',
    version: '1.10',
    tiledversion: '1.11.0',
    orientation: 'orthogonal',
    renderorder: 'right-down',
    infinite: false,
    width: map.width,
    height: map.height,
    tilewidth: options.tileWidth,
    tileheight: options.tileHeight,
    compressionlevel: -1,
    nextlayerid: 3,
    nextobjectid: objects.length + 1,
    ...(options.properties && {
      properties: Object.entries(options.properties).map(([name, value]) => ({
        name,
        type: typeof value === 'number' ? 'int' : 'string',
        value,
      })),
    }),
    tilesets: [{ firstgid, source: options.tilesetSource }],
    layers: [
      {
        id: 1,
        name: TERRAIN_LAYER_NAME,
        type: 'tilelayer',
        x: 0,
        y: 0,
        width: map.width,
        height: map.height,
        opacity: 1,
        visible: true,
        data,
      },
      {
        id: 2,
        name: RESOURCE_LAYER_NAME,
        type: 'objectgroup',
        draworder: 'topdown',
        x: 0,
        y: 0,
        opacity: 1,
        visible: true,
        objects,
      },
    ],
  };
}
