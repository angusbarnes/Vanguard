import { armyTier } from '@vanguard/game-engine';
import { z } from 'zod';
import { definitions } from '../definitions';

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
  /** Icons for the interface. The map shows them over the buildings that make them. */
  items: sheetSchema,
  units: sheetSchema,
  /** One frame per building type, plus CONSTRUCTION_FRAME. */
  buildings: sheetSchema,
  /** One frame per army tier: armyFrame. Drawn in the colour of the owner. */
  armies: sheetSchema,
  /** Goods on their way: CONVOY_FRAME. Drawn in the colour of the owner. */
  convoys: sheetSchema,
  /** The people at building sites: builderFrame. Drawn in the colour of the owner. */
  builders: sheetSchema,
  /** The marker of a battle in progress, and the grave it leaves: BATTLE_FRAMES. */
  battles: sheetSchema,
  /** One frame per kind of trophy; only the interface shows them. */
  trophies: sheetSchema,
});

export type AssetManifest = z.infer<typeof assetManifestSchema>;

/** Drawn instead of a building until it is finished. */
export const CONSTRUCTION_FRAME = 'under_construction';

/** The picture says how large an army is, but not what is in it. */
export const armyFrame = (size: number) => `army_${armyTier(definitions, size).id}`;

export const builderFrame = (pose: 'stand' | 'walk' | 'work') => `builder_${pose}`;

/** They all look the same: what is inside is a secret. */
export const CONVOY_FRAME = 'convoy';

export const BATTLE_FRAMES = { battle: 'battle', grave: 'grave' } as const;

export const ASSET_BASE = '/assets/';
export const MANIFEST_KEY = 'asset-manifest';
export const TEXTURES = {
  terrain: 'terrain-tiles',
  resources: 'resource-icons',
  items: 'item-icons',
  units: 'unit-icons',
  buildings: 'building-sprites',
  armies: 'army-sprites',
  convoys: 'convoy-sprites',
  builders: 'builders',
  battles: 'battle-markers',
} as const;
