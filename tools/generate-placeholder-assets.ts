/**
 * Generates PLACEHOLDER art and the matching asset manifest and Tiled tileset.
 *
 *   pnpm assets:placeholder
 *
 * Outputs (files that already exist are skipped, so real art is never overwritten):
 *   apps/client/public/assets/tiles/terrain.png     one 32x32 tile per terrain
 *   apps/client/public/assets/icons/resources.png   one 16x16 icon per resource
 *   apps/client/public/assets/buildings/buildings.png  one 32x32 sprite per building + scaffold
 *   apps/client/public/assets/manifest.json         id -> frame mapping (see spec 17.6)
 *   maps/alpha-world/terrain.tsj                    Tiled tileset with `terrain` properties
 *
 * To use real art, replace the PNGs and edit manifest.json. To regenerate a
 * placeholder sheet after adding a definition, delete that sheet and
 * manifest.json first, since the frame numbers may change.
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILDING_DEFINITIONS, RESOURCE_DEFINITIONS, TERRAIN_DEFINITIONS } from '@vanguard/shared';
import { createRandom } from '@vanguard/game-engine';
import { hex, PixelCanvas, type Rgba } from './png';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TILE = 32;
const ICON = 16;

type TerrainPainter = (c: PixelCanvas, ox: number, rand: () => number) => void;

const speckle = (c: PixelCanvas, ox: number, rand: () => number, colour: Rgba, n: number) => {
  for (let i = 0; i < n; i++)
    c.set(ox + Math.floor(rand() * TILE), Math.floor(rand() * TILE), colour);
};

const painters: Record<string, TerrainPainter> = {
  grassland: (c, ox, rand) => {
    c.fillRect(ox, 0, TILE, TILE, hex('#7fae5b'));
    speckle(c, ox, rand, hex('#93c26b'), 40);
    speckle(c, ox, rand, hex('#6c9a4c'), 30);
  },
  forest: (c, ox, rand) => {
    c.fillRect(ox, 0, TILE, TILE, hex('#4f7f45'));
    speckle(c, ox, rand, hex('#5d8f50'), 30);
    for (const [x, y] of [
      [8, 10],
      [22, 8],
      [15, 21],
      [26, 24],
      [5, 25],
    ] as const) {
      c.fillCircle(ox + x, y, 5, hex('#2f5a2c'));
      c.fillCircle(ox + x - 1, y - 1, 3, hex('#3c6e37'));
    }
  },
  hills: (c, ox, rand) => {
    c.fillRect(ox, 0, TILE, TILE, hex('#b39f6a'));
    speckle(c, ox, rand, hex('#a38f5c'), 40);
    c.fillCircle(ox + 10, 22, 9, hex('#9a8452'));
    c.fillCircle(ox + 23, 18, 8, hex('#a58f5c'));
    c.fillRect(ox, 22, TILE, 10, hex('#b39f6a'));
    speckle(c, ox, rand, hex('#a38f5c'), 15);
  },
  mountains: (c, ox, rand) => {
    c.fillRect(ox, 0, TILE, TILE, hex('#8a8580'));
    speckle(c, ox, rand, hex('#7a7570'), 40);
    c.fillTriangle(ox + 3, 28, ox + 14, 5, ox + 25, 28, hex('#625d58'));
    c.fillTriangle(ox + 14, 28, ox + 23, 11, ox + 31, 28, hex('#6f6a65'));
    c.fillTriangle(ox + 11, 11, ox + 14, 5, ox + 17, 11, hex('#eeeeee'));
  },
  water: (c, ox, rand) => {
    c.fillRect(ox, 0, TILE, TILE, hex('#3f78a8'));
    speckle(c, ox, rand, hex('#4683b5'), 30);
    for (const [x, y] of [
      [4, 8],
      [18, 14],
      [8, 24],
    ] as const) {
      c.fillRect(ox + x, y, 6, 1, hex('#7fb0d8'));
      c.fillRect(ox + x + 6, y - 1, 4, 1, hex('#7fb0d8'));
    }
  },
  desert: (c, ox, rand) => {
    c.fillRect(ox, 0, TILE, TILE, hex('#dcc890'));
    speckle(c, ox, rand, hex('#c9b47b'), 45);
    speckle(c, ox, rand, hex('#ead9a6'), 25);
  },
};

const resourceColours: Record<string, string> = {
  iron: '#9aa3ad',
  copper: '#d97a3a',
  gold: '#f2c94c',
  wood: '#8b5a2b',
  crude_oil: '#1d1a26',
};

function skipIfExists(path: string) {
  if (existsSync(path)) {
    console.error(`Skipping placeholder: asset already exists ${path}`);
    return true;
  }

  return false;
}

function writeJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  if (skipIfExists(path)) {
    return;
  }

  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function writePng(path: string, canvas: PixelCanvas) {
  mkdirSync(dirname(path), { recursive: true });
  if (skipIfExists(path)) {
    return;
  }

  writeFileSync(path, canvas.toPng());
}

// --- Terrain tilesheet ---
const terrainSheet = new PixelCanvas(TILE * TERRAIN_DEFINITIONS.length, TILE);
const terrainFrames: Record<string, number> = {};
TERRAIN_DEFINITIONS.forEach((terrain, i) => {
  const paint = painters[terrain.id];
  if (!paint) throw new Error(`No placeholder painter for terrain "${terrain.id}"`);
  paint(terrainSheet, i * TILE, createRandom(1000 + i));
  terrainFrames[terrain.id] = i;
});
writePng(resolve(ROOT, 'apps/client/public/assets/tiles/terrain.png'), terrainSheet);

// --- Resource icons ---
const iconSheet = new PixelCanvas(ICON * RESOURCE_DEFINITIONS.length, ICON);
const resourceFrames: Record<string, number> = {};
RESOURCE_DEFINITIONS.forEach((resource, i) => {
  const ox = i * ICON;
  const colour = resourceColours[resource.id] ?? '#ff00ff';
  iconSheet.fillCircle(ox + 8, 8, 7, hex('#1b1a12'));
  if (resource.id === 'crude_oil') {
    // A dark drop on a pale disc, so that it stands out against water.
    iconSheet.fillCircle(ox + 8, 8, 6, hex('#e9dfc4'));
    iconSheet.fillTriangle(ox + 5, 9, ox + 8, 3, ox + 11, 9, hex(colour));
    iconSheet.fillCircle(ox + 8, 10, 3, hex(colour));
    iconSheet.set(ox + 7, 10, hex('#8d86a8'));
  } else if (resource.category === 'organic') {
    iconSheet.fillCircle(ox + 8, 8, 6, hex(colour));
    iconSheet.fillCircle(ox + 8, 8, 3, hex('#c8955a'));
    iconSheet.fillCircle(ox + 8, 8, 1.5, hex(colour));
  } else {
    iconSheet.fillCircle(ox + 8, 8, 6, hex(colour));
    iconSheet.fillCircle(ox + 6, 6, 2, hex('#ffffff', 140));
  }
  resourceFrames[resource.id] = i;
});
writePng(resolve(ROOT, 'apps/client/public/assets/icons/resources.png'), iconSheet);

// --- Building sprites (transparent background, drawn over terrain) ---
const buildingPainters: Record<string, (c: PixelCanvas, ox: number) => void> = {
  capital: (c, ox) => {
    c.fillRect(ox + 3, 12, 26, 17, hex('#2b2620'));
    c.fillRect(ox + 4, 13, 24, 15, hex('#c9bfa8'));
    for (const x of [3, 12, 21]) {
      c.fillRect(ox + x, 5, 8, 23, hex('#2b2620'));
      c.fillRect(ox + x + 1, 8, 6, 19, hex('#ded5bf'));
      c.fillTriangle(ox + x, 8, ox + x + 4, 1, ox + x + 8, 8, hex('#8c3b3b'));
    }
    c.fillRect(ox + 13, 20, 6, 8, hex('#4a3424'));
  },
  mine: (c, ox) => {
    c.fillTriangle(ox + 2, 28, ox + 16, 5, ox + 30, 28, hex('#2b2620'));
    c.fillTriangle(ox + 4, 27, ox + 16, 7, ox + 28, 27, hex('#77706a'));
    c.fillRect(ox + 10, 16, 12, 12, hex('#6b4a2b'));
    c.fillRect(ox + 12, 18, 8, 10, hex('#15120f'));
    c.fillRect(ox + 9, 14, 14, 2, hex('#8b5a2b'));
  },
  rig: (c, ox) => {
    // Legs in the water, a platform, a derrick and a cabin that hides the deposit icon.
    for (const x of [6, 14, 23]) c.fillRect(ox + x, 21, 3, 9, hex('#2b2620'));
    c.fillRect(ox + 3, 18, 26, 5, hex('#2b2620'));
    c.fillRect(ox + 4, 19, 24, 3, hex('#d9a441'));
    c.fillRect(ox + 9, 8, 18, 10, hex('#2b2620'));
    c.fillRect(ox + 10, 9, 16, 9, hex('#7d8a94'));
    c.fillRect(ox + 21, 12, 3, 3, hex('#f2d98a'));
    c.fillTriangle(ox + 6, 18, ox + 13, 2, ox + 20, 18, hex('#2b2620'));
    c.fillTriangle(ox + 8, 18, ox + 13, 6, ox + 18, 18, hex('#c4513c'));
    for (const y of [10, 14]) c.fillRect(ox + 8, y, 10, 1, hex('#2b2620'));
  },
  lumbermill: (c, ox) => {
    c.fillRect(ox + 4, 14, 19, 14, hex('#2b2620'));
    c.fillRect(ox + 5, 15, 17, 12, hex('#a8733f'));
    c.fillTriangle(ox + 2, 15, ox + 13, 5, ox + 25, 15, hex('#5a3620'));
    c.fillRect(ox + 10, 19, 6, 8, hex('#4a2f1a'));
    for (const [x, y] of [
      [25, 25],
      [28, 25],
      [26, 21],
    ] as const) {
      c.fillCircle(ox + x, y, 3, hex('#3b2513'));
      c.fillCircle(ox + x, y, 2, hex('#c8955a'));
    }
  },
};
const CONSTRUCTION_FRAME = 'under_construction';
const buildingSheet = new PixelCanvas(TILE * (BUILDING_DEFINITIONS.length + 1), TILE);
const buildingFrames: Record<string, number> = {};
BUILDING_DEFINITIONS.forEach((building, i) => {
  const paint = buildingPainters[building.id];
  if (!paint) throw new Error(`No placeholder painter for building "${building.id}"`);
  paint(buildingSheet, i * TILE);
  buildingFrames[building.id] = i;
});
{
  const ox = BUILDING_DEFINITIONS.length * TILE;
  buildingSheet.fillRect(ox + 4, 26, 24, 3, hex('#6b4a2b'));
  for (const x of [5, 15, 25]) buildingSheet.fillRect(ox + x, 6, 2, 22, hex('#c8955a'));
  for (const y of [8, 17]) buildingSheet.fillRect(ox + 4, y, 24, 2, hex('#a8733f'));
  buildingFrames[CONSTRUCTION_FRAME] = BUILDING_DEFINITIONS.length;
}
writePng(resolve(ROOT, 'apps/client/public/assets/buildings/buildings.png'), buildingSheet);

// --- Manifest (client) ---
writeJson(resolve(ROOT, 'apps/client/public/assets/manifest.json'), {
  $comment:
    'Asset manifest. Maps definition ids to spritesheet frames. See spec 17.6 (art conventions).',
  version: 1,
  tileSize: TILE,
  terrain: {
    image: 'tiles/terrain.png',
    frameWidth: TILE,
    frameHeight: TILE,
    frames: terrainFrames,
  },
  resources: {
    image: 'icons/resources.png',
    frameWidth: ICON,
    frameHeight: ICON,
    frames: resourceFrames,
  },
  buildings: {
    image: 'buildings/buildings.png',
    frameWidth: TILE,
    frameHeight: TILE,
    frames: buildingFrames,
  },
});

// --- Tiled tileset (for editing maps in Tiled) ---
writeJson(resolve(ROOT, 'maps/alpha-world/terrain.tsj'), {
  type: 'tileset',
  version: '1.10',
  tiledversion: '1.11.0',
  name: 'terrain',
  image: '../../apps/client/public/assets/tiles/terrain.png',
  imagewidth: terrainSheet.width,
  imageheight: terrainSheet.height,
  tilewidth: TILE,
  tileheight: TILE,
  tilecount: TERRAIN_DEFINITIONS.length,
  columns: TERRAIN_DEFINITIONS.length,
  margin: 0,
  spacing: 0,
  tiles: TERRAIN_DEFINITIONS.map((terrain, i) => ({
    id: i,
    properties: [{ name: 'terrain', type: 'string', value: terrain.id }],
  })),
});

console.log('Placeholder assets written.');
