import { z } from 'zod';

/**
 * Asset manifest (public/assets/manifest.json). Maps definition ids to frames
 * in spritesheets so art can be replaced without code changes: drop in new
 * PNGs and update the frame numbers. See spec 17.6 (art conventions).
 */
const sheetSchema = z.object({
  image: z.string(),
  frameWidth: z.number().int().positive(),
  frameHeight: z.number().int().positive(),
  frames: z.record(z.string(), z.number().int().nonnegative()),
});

export const assetManifestSchema = z.object({
  version: z.literal(1),
  tileSize: z.number().int().positive(),
  terrain: sheetSchema,
  resources: sheetSchema,
  /** Icons for the interface; the map does not draw these yet. */
  items: sheetSchema,
  units: sheetSchema,
  /** One frame per building type, plus CONSTRUCTION_FRAME. */
  buildings: sheetSchema,
  /** Banners: ARMY_FRAMES. */
  armies: sheetSchema,
  /** The people at building sites: builderFrame. */
  builders: sheetSchema,
  /** The marker of a battle in progress, and the grave it leaves: BATTLE_FRAMES. */
  battles: sheetSchema,
  /** One frame per kind of trophy; only the interface shows them. */
  trophies: sheetSchema,
});

export type AssetManifest = z.infer<typeof assetManifestSchema>;

/** Drawn instead of a building until it is finished. */
export const CONSTRUCTION_FRAME = 'under_construction';

/** The banner says whose army it is, not what is in it. */
export const ARMY_FRAMES = { own: 'army_own', rival: 'army_rival' } as const;

export const builderFrame = (own: boolean, pose: 'stand' | 'walk' | 'work') =>
  `builder_${own ? 'own' : 'rival'}_${pose}`;

export const BATTLE_FRAMES = { battle: 'battle', grave: 'grave' } as const;

export const ASSET_BASE = '/assets/';
export const MANIFEST_KEY = 'asset-manifest';
export const TEXTURES = {
  terrain: 'terrain-tiles',
  resources: 'resource-icons',
  buildings: 'building-sprites',
  armies: 'army-banners',
  builders: 'builders',
  battles: 'battle-markers',
} as const;
