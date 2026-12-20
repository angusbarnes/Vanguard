/**
 * Generates PLACEHOLDER art and the matching asset manifest and Tiled tileset.
 *
 *   pnpm assets:placeholder
 *
 * Outputs (overwritten):
 *   apps/client/public/assets/tiles/terrain.png     one 32x32 tile per terrain
 *   apps/client/public/assets/icons/resources.png   one 16x16 icon per resource
 *   apps/client/public/assets/manifest.json         id -> frame mapping (see spec 17.6)
 *   maps/alpha-world/terrain.tsj                    Tiled tileset with `terrain` properties
 *
 * To use real art, replace the PNGs and edit manifest.json; there is no need
 * to run this script again (it would overwrite them).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESOURCE_DEFINITIONS, TERRAIN_DEFINITIONS } from '@vanguard/shared';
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
};

function writeJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function writePng(path: string, canvas: PixelCanvas) {
  mkdirSync(dirname(path), { recursive: true });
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
  if (resource.category === 'organic') {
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
