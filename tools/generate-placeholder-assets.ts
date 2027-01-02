/**
 * Generates PLACEHOLDER art and the matching asset manifest and Tiled tileset.
 *
 *   pnpm assets:placeholder
 *
 * Outputs (what is there already is kept, so real art is never overwritten):
 *   apps/client/public/assets/tiles/terrain.png     one 32x32 tile per terrain
 *   apps/client/public/assets/icons/resources.png   one 16x16 icon per resource
 *   apps/client/public/assets/icons/items.png       one 16x16 icon per manufactured item
 *   apps/client/public/assets/icons/units.png       one 16x16 icon per unit type
 *   apps/client/public/assets/buildings/buildings.png  one 32x32 sprite per building + scaffold
 *   apps/client/public/assets/armies/armies.png     one 32x32 sprite per army tier, in grey
 *   apps/client/public/assets/convoys/convoys.png   32x32 cart with a horse, in grey
 *   apps/client/public/assets/builders/builders.png  16x16 people in three poses, in grey
 *   apps/client/public/assets/battles/battles.png   32x32 markers: a battle in progress, and a grave
 *   apps/client/public/assets/trophies/trophies.png  one 32x32 sprite per kind of trophy
 *   apps/client/public/assets/manifest.json         id -> frame mapping (see spec 17.6)
 *   maps/alpha-world/terrain.tsj                    Tiled tileset with `terrain` properties
 *
 * To use real art, replace the PNGs and edit manifest.json. After a definition has
 * been added, run this again: its picture is added to the end of the sheet, and
 * every picture that is there stays as it is. To redraw a placeholder, delete
 * its entry from the manifest.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARMY_TIER_DEFINITIONS,
  BUILDING_DEFINITIONS,
  ITEM_DEFINITIONS,
  RESOURCE_DEFINITIONS,
  TERRAIN_DEFINITIONS,
  TROPHY_DEFINITIONS,
  UNIT_DEFINITIONS,
} from '@vanguard/shared';
import { createRandom } from '@vanguard/game-engine';
import { decodePng, hex, PixelCanvas, type Rgba } from './png';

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
  food: '#f2d25c',
};

/** Crops and catches, on a disc of soil or water. */
const foodPainters: Record<string, (c: PixelCanvas, ox: number) => void> = {
  potatoes: (c, ox) => {
    c.fillCircle(ox + 8, 8, 6, hex('#5a4128'));
    c.fillCircle(ox + 6, 7, 3, hex('#d9b27a'));
    c.fillCircle(ox + 10, 10, 2.5, hex('#c99a5c'));
    for (const [x, y] of [
      [5, 6],
      [7, 8],
      [10, 9],
    ] as const) {
      c.set(ox + x, y, hex('#7d5a34'));
    }
  },
  fish: (c, ox) => {
    c.fillCircle(ox + 8, 8, 6, hex('#3f78a8'));
    c.fillCircle(ox + 7, 8, 3, hex('#d5dde4'));
    c.fillRect(ox + 4, 7, 7, 3, hex('#d5dde4'));
    c.fillTriangle(ox + 9, 8, ox + 13, 5, ox + 13, 11, hex('#a9b8c4'));
    c.set(ox + 5, 7, hex('#1b1a12'));
  },
  wheat: (c, ox) => {
    c.fillCircle(ox + 8, 8, 6, hex('#6b4a2b'));
    for (const x of [5, 8, 11]) {
      c.fillRect(ox + x, 4, 1, 9, hex('#c9a13c'));
      for (const y of [4, 6, 8]) c.fillRect(ox + x - 1, y, 3, 1, hex('#f2d25c'));
    }
  },
  corn: (c, ox) => {
    c.fillCircle(ox + 8, 8, 6, hex('#4f6b32'));
    c.fillRect(ox + 6, 3, 4, 9, hex('#f7c331'));
    for (const y of [4, 6, 8]) {
      c.set(ox + 7, y, hex('#d99a1e'));
      c.set(ox + 9, y + 1, hex('#d99a1e'));
    }
    c.fillTriangle(ox + 3, 7, ox + 8, 14, ox + 7, 12, hex('#93c26b'));
    c.fillTriangle(ox + 13, 7, ox + 8, 14, ox + 9, 12, hex('#93c26b'));
  },
  honey: (c, ox) => {
    // A jar with a label.
    c.fillRect(ox + 3, 4, 10, 11, hex('#1b1a12'));
    c.fillRect(ox + 4, 5, 8, 9, hex('#e89a1c'));
    c.fillRect(ox + 5, 6, 2, 7, hex('#ffcf5a'));
    c.fillRect(ox + 4, 1, 8, 3, hex('#1b1a12'));
    c.fillRect(ox + 5, 2, 6, 2, hex('#c4513c'));
    c.fillRect(ox + 6, 8, 5, 4, hex('#f1ecdc'));
  },
  sunflowers: (c, ox) => {
    c.fillCircle(ox + 8, 8, 6, hex('#4f7f45'));
    for (const [x, y] of [
      [8, 3],
      [12, 5],
      [13, 8],
      [12, 11],
      [8, 13],
      [4, 11],
      [3, 8],
      [4, 5],
    ] as const) {
      c.fillCircle(ox + x, y, 1.5, hex('#ffd23c'));
    }
    c.fillCircle(ox + 8, 8, 4, hex('#ffd23c'));
    c.fillCircle(ox + 8, 8, 2.5, hex('#5a3620'));
  },
};

interface Sheet {
  image: string;
  frameWidth: number;
  frameHeight: number;
  frames: Record<string, number>;
}

const ASSETS = resolve(ROOT, 'apps/client/public/assets');
const MANIFEST = resolve(ASSETS, 'manifest.json');
const manifest: Record<string, unknown> = existsSync(MANIFEST)
  ? (JSON.parse(readFileSync(MANIFEST, 'utf8')) as Record<string, unknown>)
  : {
      $comment:
        'Asset manifest. Maps definition ids to spritesheet frames. See spec 17.6 (art conventions).',
      version: 1,
      tileSize: TILE,
    };

/**
 * Makes sure that a sheet has a picture for every id, and notes their frames in
 * the manifest. Pictures that are there already are not touched: missing ones
 * are drawn at the end of the row.
 */
function ensureSheet(
  key: string,
  image: string,
  size: number,
  ids: readonly string[],
  paint: (canvas: PixelCanvas, ox: number, id: string) => void,
): void {
  const path = resolve(ASSETS, image);
  const known = manifest[key] as Sheet | undefined;
  const existing = known && existsSync(path) ? decodePng(readFileSync(path)) : null;
  const frames: Record<string, number> = existing ? { ...known!.frames } : {};
  const missing = ids.filter((id) => !(id in frames));
  if (missing.length === 0) return;

  const first = existing ? Math.ceil(existing.width / size) : 0;
  const sheet = new PixelCanvas(size * (first + missing.length), size);
  if (existing) sheet.paste(existing);
  missing.forEach((id, i) => {
    paint(sheet, (first + i) * size, id);
    frames[id] = first + i;
  });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, sheet.toPng());
  manifest[key] = { image, frameWidth: size, frameHeight: size, frames };
  console.log(`${image}: added ${missing.join(', ')}`);
}

/** The painter of an id, which every definition must have. */
function painterFor<T>(painterMap: Record<string, T>, kind: string, id: string): T {
  const painter = painterMap[id];
  if (!painter) throw new Error(`No placeholder painter for ${kind} "${id}"`);
  return painter;
}

const ids = (definitions: readonly { id: string }[]) => definitions.map((d) => d.id);

// --- Terrain tilesheet ---
ensureSheet('terrain', 'tiles/terrain.png', TILE, ids(TERRAIN_DEFINITIONS), (c, ox, id) => {
  const seed = 1000 + TERRAIN_DEFINITIONS.findIndex((t) => t.id === id);
  painterFor(painters, 'terrain', id)(c, ox, createRandom(seed));
});

// --- Resource icons ---
ensureSheet('resources', 'icons/resources.png', ICON, ids(RESOURCE_DEFINITIONS), (c, ox, id) => {
  const resource = RESOURCE_DEFINITIONS.find((r) => r.id === id)!;
  const colour = resourceColours[id] ?? '#ff00ff';
  c.fillCircle(ox + 8, 8, 7, hex('#1b1a12'));
  if (id === 'crude_oil') {
    // A dark drop on a pale disc, so that it stands out against water.
    c.fillCircle(ox + 8, 8, 6, hex('#e9dfc4'));
    c.fillTriangle(ox + 5, 9, ox + 8, 3, ox + 11, 9, hex(colour));
    c.fillCircle(ox + 8, 10, 3, hex(colour));
    c.set(ox + 7, 10, hex('#8d86a8'));
  } else if (id === 'food') {
    // An ear of wheat.
    c.fillCircle(ox + 8, 8, 6, hex('#4f6b32'));
    c.fillRect(ox + 8, 3, 1, 11, hex(colour));
    for (const y of [4, 7, 10]) {
      c.fillRect(ox + 5, y, 3, 2, hex(colour));
      c.fillRect(ox + 9, y, 3, 2, hex(colour));
    }
  } else if (foodPainters[id]) {
    foodPainters[id](c, ox);
  } else if (resource.category === 'organic') {
    c.fillCircle(ox + 8, 8, 6, hex(colour));
    c.fillCircle(ox + 8, 8, 3, hex('#c8955a'));
    c.fillCircle(ox + 8, 8, 1.5, hex(colour));
  } else {
    c.fillCircle(ox + 8, 8, 6, hex(colour));
    c.fillCircle(ox + 6, 6, 2, hex('#ffffff', 140));
  }
});

// --- Item and unit icons ---
type IconPainter = (c: PixelCanvas, ox: number) => void;
const INK = hex('#1b1a12');

const itemPainters: Record<string, IconPainter> = {
  scrap: (c, ox) => {
    // A heap of bent metal.
    c.fillRect(ox + 2, 11, 12, 4, INK);
    c.fillRect(ox + 3, 12, 10, 2, hex('#8a8f98'));
    c.fillTriangle(ox + 3, 11, ox + 6, 4, ox + 9, 11, INK);
    c.fillTriangle(ox + 5, 11, ox + 6, 7, ox + 7, 11, hex('#b8652f'));
    c.fillRect(ox + 9, 6, 2, 6, INK);
    c.fillRect(ox + 10, 5, 4, 2, INK);
  },
  coins: (c, ox) => {
    for (const [x, y] of [
      [5, 11],
      [11, 11],
      [8, 6],
    ] as const) {
      c.fillCircle(ox + x, y, 4.5, INK);
      c.fillCircle(ox + x, y, 3.5, hex('#f2c94c'));
      c.fillRect(ox + x, y - 2, 1, 4, hex('#b8862a'));
    }
  },
  eggs: (c, ox) => {
    for (const [x, y, colour] of [
      [5, 9, '#f4e6d0'],
      [11, 10, '#e0b48c'],
    ] as const) {
      c.fillCircle(ox + x, y, 4.5, INK);
      c.fillCircle(ox + x, y - 2, 3.5, INK);
      c.fillCircle(ox + x, y, 3.5, hex(colour));
      c.fillCircle(ox + x, y - 2, 2.5, hex(colour));
    }
  },
  chicks: (c, ox) => {
    // A baby chicken, yellow all over.
    c.fillCircle(ox + 7, 10, 5.5, INK);
    c.fillCircle(ox + 10, 5, 4, INK);
    c.fillCircle(ox + 7, 10, 4.5, hex('#ffd94f'));
    c.fillCircle(ox + 10, 5, 3, hex('#ffd94f'));
    c.fillRect(ox + 13, 5, 2, 2, hex('#e8842c'));
    c.set(ox + 11, 4, INK);
    c.fillRect(ox + 4, 9, 4, 2, hex('#e8b52e'));
    for (const x of [6, 9]) c.fillRect(ox + x, 14, 1, 2, hex('#e8842c'));
  },
  poultry: (c, ox) => {
    // A roast leg.
    c.fillCircle(ox + 6, 6, 5.5, INK);
    c.fillCircle(ox + 6, 6, 4.5, hex('#c07a3a'));
    c.fillCircle(ox + 5, 5, 2, hex('#d99a58'));
    for (let i = 0; i < 4; i++) c.fillRect(ox + 9 + i, 9 + i, 3, 3, INK);
    for (let i = 0; i < 4; i++) c.fillRect(ox + 10 + i, 10 + i, 1, 1, hex('#f1ecdc'));
    c.fillCircle(ox + 14, 14, 1.5, hex('#f1ecdc'));
  },
  steak: (c, ox) => {
    c.fillCircle(ox + 6, 7, 5.5, INK);
    c.fillCircle(ox + 10, 9, 5.5, INK);
    c.fillCircle(ox + 6, 7, 4.5, hex('#f0d5c0'));
    c.fillCircle(ox + 10, 9, 4.5, hex('#f0d5c0'));
    c.fillCircle(ox + 6, 7, 3.5, hex('#b8433a'));
    c.fillCircle(ox + 10, 9, 3.5, hex('#b8433a'));
    c.fillCircle(ox + 5, 6, 1.5, hex('#f0d5c0'));
  },
  firearms: (c, ox) => {
    c.fillRect(ox + 1, 4, 14, 4, INK);
    c.fillRect(ox + 2, 5, 12, 2, hex('#9aa3ad'));
    c.fillRect(ox + 2, 7, 4, 7, INK);
    c.fillRect(ox + 3, 8, 2, 5, hex('#8b5a2b'));
    c.fillRect(ox + 7, 8, 3, 3, INK);
  },
  engines: (c, ox) => {
    c.fillRect(ox + 2, 5, 12, 10, INK);
    c.fillRect(ox + 3, 6, 10, 8, hex('#8a8f94'));
    for (const x of [4, 7, 10]) c.fillRect(ox + x, 2, 2, 5, INK);
    c.fillCircle(ox + 8, 10, 3, INK);
    c.fillCircle(ox + 8, 10, 1.5, hex('#d9b45a'));
  },
  explosives: (c, ox) => {
    for (const x of [2, 6, 10]) {
      c.fillRect(ox + x, 5, 4, 10, INK);
      c.fillRect(ox + x + 1, 6, 2, 8, hex('#c4513c'));
    }
    c.fillRect(ox + 2, 9, 12, 2, hex('#e9dfc4'));
    c.fillRect(ox + 8, 1, 1, 4, INK);
    c.fillRect(ox + 9, 1, 3, 2, hex('#f2a33c'));
  },
  ammunition: (c, ox) => {
    for (const x of [2, 6, 10]) {
      c.fillRect(ox + x, 5, 4, 10, INK);
      c.fillTriangle(ox + x, 5, ox + x + 2, 1, ox + x + 4, 5, INK);
      c.fillRect(ox + x + 1, 6, 2, 8, hex('#d9b45a'));
      c.fillRect(ox + x + 1, 4, 2, 2, hex('#d97a3a'));
    }
  },
  shells: (c, ox) => {
    c.fillRect(ox + 4, 6, 8, 10, INK);
    c.fillTriangle(ox + 4, 6, ox + 8, 0, ox + 12, 6, INK);
    c.fillRect(ox + 5, 7, 6, 8, hex('#8a9a5c'));
    c.fillTriangle(ox + 5, 7, ox + 8, 2, ox + 11, 7, hex('#d9b45a'));
    c.fillRect(ox + 5, 12, 6, 1, hex('#c4513c'));
  },
  fuel: (c, ox) => {
    // A jerrycan.
    c.fillRect(ox + 3, 4, 10, 11, INK);
    c.fillRect(ox + 4, 5, 8, 9, hex('#c4513c'));
    c.fillRect(ox + 4, 1, 4, 3, INK);
    c.fillRect(ox + 9, 2, 4, 2, INK);
    for (let i = 0; i < 6; i++) {
      c.set(ox + 5 + i, 7 + i, hex('#e88a72'));
      c.set(ox + 10 - i, 7 + i, hex('#e88a72'));
    }
  },
};

/** A soldier's head and shoulders, in the uniform of every foot unit. */
const soldier: IconPainter = (c, ox) => {
  c.fillRect(ox + 2, 8, 8, 7, INK);
  c.fillRect(ox + 3, 9, 6, 6, hex('#5f7f4a'));
  c.fillCircle(ox + 6, 5, 3.5, INK);
  c.fillCircle(ox + 6, 5, 2.5, hex('#e0b48c'));
  c.fillRect(ox + 3, 1, 6, 3, hex('#465f36'));
};

/** A gun on two wheels, its barrel raised by `rise` pixels. */
const gun = (c: PixelCanvas, ox: number, rise: number, thickness: number) => {
  for (let i = 0; i < 10; i++) {
    c.fillRect(ox + 5 + i, 9 - Math.round((i * rise) / 9), 2, thickness + 2, INK);
  }
  for (let i = 0; i < 9; i++) {
    c.fillRect(ox + 6 + i, 10 - Math.round((i * rise) / 9), 1, thickness, hex('#82916a'));
  }
  c.fillRect(ox + 1, 12, 9, 2, INK);
  c.fillCircle(ox + 6, 12, 3.5, INK);
  c.fillCircle(ox + 6, 12, 1.5, hex('#9aa597'));
};

const unitPainters: Record<string, IconPainter> = {
  machine_gunners: (c, ox) => {
    soldier(c, ox);
    c.fillRect(ox + 7, 9, 9, 3, INK);
    c.fillRect(ox + 8, 10, 7, 1, hex('#b9c0c6'));
    c.fillRect(ox + 10, 12, 1, 3, INK);
    c.fillRect(ox + 13, 12, 1, 3, INK);
  },
  anti_tank: (c, ox) => {
    soldier(c, ox);
    for (let i = 0; i < 9; i++) c.fillRect(ox + 7 + i, 12 - i, 2, 2, INK);
    c.fillRect(ox + 13, 3, 3, 3, hex('#c4513c'));
  },
  engineers: (c, ox) => {
    soldier(c, ox);
    c.fillRect(ox + 4, 1, 4, 3, hex('#d9a441'));
    for (let i = 0; i < 8; i++) c.fillRect(ox + 8 + i, 14 - i, 2, 1, hex('#c8955a'));
    c.fillRect(ox + 12, 3, 4, 4, INK);
    c.fillRect(ox + 13, 4, 2, 2, hex('#b9c0c6'));
  },
  armoured_car: (c, ox) => {
    c.fillRect(ox + 1, 7, 14, 6, INK);
    c.fillRect(ox + 2, 8, 12, 4, hex('#82916a'));
    c.fillRect(ox + 4, 3, 7, 5, INK);
    c.fillRect(ox + 5, 4, 5, 3, hex('#9fb0b8'));
    for (const x of [4, 12]) {
      c.fillCircle(ox + x, 13, 2.5, INK);
      c.fillCircle(ox + x, 13, 1, hex('#9aa597'));
    }
  },
  field_artillery: (c, ox) => gun(c, ox, 3, 1),
  siege_howitzer: (c, ox) => gun(c, ox, 7, 3),
  infantry: (c, ox) => {
    c.fillRect(ox + 4, 7, 8, 8, INK);
    c.fillRect(ox + 5, 8, 6, 7, hex('#5f7f4a'));
    c.fillCircle(ox + 8, 5, 3.5, INK);
    c.fillCircle(ox + 8, 5, 2.5, hex('#e0b48c'));
    c.fillRect(ox + 5, 1, 6, 3, hex('#465f36'));
    c.fillRect(ox + 12, 2, 1, 12, hex('#c9bfa8'));
  },
  cavalry: (c, ox) => {
    // A horse's head.
    c.fillRect(ox + 5, 6, 7, 9, INK);
    c.fillTriangle(ox + 1, 9, ox + 9, 1, ox + 12, 9, INK);
    c.fillRect(ox + 6, 7, 5, 8, hex('#a8733f'));
    c.fillTriangle(ox + 3, 8, ox + 9, 3, ox + 11, 8, hex('#a8733f'));
    c.fillRect(ox + 11, 3, 2, 10, hex('#4a2f1a'));
    c.set(ox + 8, 6, INK);
  },
  inflatable_tank: (c, ox) => {
    // Rounder than it should be, with a valve and patches.
    c.fillRect(ox, 9, 16, 6, INK);
    c.fillCircle(ox + 4, 12, 3, hex('#a9bd84'));
    c.fillCircle(ox + 8, 12, 3, hex('#a9bd84'));
    c.fillCircle(ox + 12, 12, 3, hex('#a9bd84'));
    c.fillCircle(ox + 7, 6, 5, INK);
    c.fillCircle(ox + 7, 6, 4, hex('#bccf98'));
    c.fillRect(ox + 11, 5, 5, 3, INK);
    c.fillRect(ox + 11, 6, 4, 1, hex('#bccf98'));
    c.fillCircle(ox + 6, 5, 1.5, hex('#e4efca'));
    c.fillRect(ox + 8, 7, 2, 2, hex('#e8842c'));
    c.fillRect(ox + 1, 8, 2, 2, hex('#c4513c'));
  },
  tank: (c, ox) => {
    c.fillRect(ox, 9, 16, 6, INK);
    c.fillRect(ox + 1, 10, 14, 2, hex('#6d7a56'));
    for (const x of [2, 6, 10, 13]) c.fillRect(ox + x, 13, 2, 1, hex('#9aa597'));
    c.fillRect(ox + 3, 4, 8, 6, INK);
    c.fillRect(ox + 4, 5, 6, 4, hex('#82916a'));
    c.fillRect(ox + 10, 6, 6, 2, INK);
  },
};

// Coins are money and not an item, but have their icon among them.
const ITEM_ICONS = [...ids(ITEM_DEFINITIONS), 'coins'];
ensureSheet('items', 'icons/items.png', ICON, ITEM_ICONS, (c, ox, id) =>
  painterFor(itemPainters, 'item', id)(c, ox),
);
ensureSheet('units', 'icons/units.png', ICON, ids(UNIT_DEFINITIONS), (c, ox, id) =>
  painterFor(unitPainters, 'unit', id)(c, ox),
);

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
  university: (c, ox) => {
    // Steps, columns and a domed roof.
    c.fillCircle(ox + 16, 11, 8, hex('#2b2620'));
    c.fillCircle(ox + 16, 11, 7, hex('#5b86a8'));
    c.fillRect(ox + 2, 11, 28, 18, hex('#2b2620'));
    c.fillRect(ox + 3, 12, 26, 3, hex('#ded5bf'));
    c.fillRect(ox + 4, 16, 24, 10, hex('#8f8672'));
    for (const x of [5, 11, 18, 24]) c.fillRect(ox + x, 16, 3, 10, hex('#ded5bf'));
    c.fillRect(ox + 3, 26, 26, 2, hex('#c9bfa8'));
  },
  factory: (c, ox) => {
    for (const x of [20, 25]) {
      c.fillRect(ox + x, 3, 4, 14, hex('#2b2620'));
      c.fillRect(ox + x + 1, 4, 2, 13, hex('#a35240'));
    }
    c.fillRect(ox + 2, 15, 28, 14, hex('#2b2620'));
    for (const x of [2, 8, 14])
      c.fillTriangle(ox + x, 16, ox + x, 9, ox + x + 7, 16, hex('#2b2620'));
    c.fillRect(ox + 3, 16, 26, 12, hex('#8a8f94'));
    for (const x of [5, 11, 17]) c.fillRect(ox + x, 18, 4, 3, hex('#f2d98a'));
    c.fillRect(ox + 22, 20, 6, 8, hex('#4a4f55'));
  },
  barracks: (c, ox) => {
    c.fillRect(ox + 25, 2, 1, 14, hex('#2b2620'));
    c.fillTriangle(ox + 26, 2, ox + 31, 4, ox + 26, 7, hex('#c4513c'));
    c.fillRect(ox + 3, 15, 26, 14, hex('#2b2620'));
    c.fillRect(ox + 4, 16, 24, 12, hex('#7d8a5c'));
    c.fillTriangle(ox + 1, 16, ox + 16, 7, ox + 31, 16, hex('#46523a'));
    c.fillRect(ox + 13, 20, 6, 8, hex('#2b2620'));
    for (const x of [6, 22]) c.fillRect(ox + x, 19, 4, 3, hex('#f2d98a'));
  },
  refinery: (c, ox) => {
    // Two columns, a tank and a flare.
    c.fillRect(ox + 27, 8, 2, 20, hex('#2b2620'));
    c.fillTriangle(ox + 25, 8, ox + 28, 2, ox + 31, 8, hex('#f2a33c'));
    for (const [x, y] of [
      [4, 5],
      [11, 9],
    ] as const) {
      c.fillRect(ox + x, y, 6, 23 - y + 5, hex('#2b2620'));
      c.fillRect(ox + x + 1, y + 1, 4, 26 - y, hex('#b9c0c6'));
    }
    c.fillCircle(ox + 21, 22, 6, hex('#2b2620'));
    c.fillCircle(ox + 21, 22, 5, hex('#8a8f94'));
    c.fillRect(ox + 2, 27, 28, 2, hex('#2b2620'));
  },
  farm: (c, ox) => {
    // A barn behind rows of wheat.
    c.fillRect(ox + 4, 8, 14, 12, hex('#2b2620'));
    c.fillRect(ox + 5, 9, 12, 10, hex('#a35240'));
    c.fillTriangle(ox + 2, 9, ox + 11, 2, ox + 20, 9, hex('#5a3620'));
    c.fillRect(ox + 9, 13, 4, 6, hex('#4a2f1a'));
    c.fillRect(ox + 2, 19, 28, 11, hex('#6b4a2b'));
    for (const y of [20, 23, 26]) {
      for (let x = 3; x < 29; x += 4) c.fillRect(ox + x, y, 2, 2, hex('#f2d25c'));
    }
  },
  chicken_farm: (c, ox) => {
    // A coop with a ramp, and hens in front of it.
    c.fillRect(ox + 5, 8, 18, 13, hex('#2b2620'));
    c.fillRect(ox + 6, 9, 16, 11, hex('#c8955a'));
    c.fillTriangle(ox + 3, 9, ox + 14, 1, ox + 25, 9, hex('#8c3b3b'));
    c.fillRect(ox + 11, 12, 6, 8, hex('#4a2f1a'));
    c.fillRect(ox + 2, 21, 28, 9, hex('#7fae5b'));
    for (let i = 0; i < 5; i++) c.fillRect(ox + 11 - i, 20 + i, 6, 1, hex('#8b5a2b'));
    for (const [x, y] of [
      [20, 23],
      [26, 26],
      [5, 26],
    ] as const) {
      c.fillCircle(ox + x, y, 2.5, hex('#2b2620'));
      c.fillCircle(ox + x, y, 1.5, hex('#f4f0e6'));
      c.set(ox + x + 1, y - 3, hex('#c4513c'));
    }
  },
  cow_farm: (c, ox) => {
    // A long stable, and a spotted cow behind a fence.
    c.fillRect(ox + 2, 7, 28, 10, hex('#2b2620'));
    c.fillRect(ox + 3, 8, 26, 9, hex('#a35240'));
    c.fillTriangle(ox + 1, 8, ox + 16, 1, ox + 31, 8, hex('#5a5f66'));
    c.fillRect(ox + 13, 10, 6, 7, hex('#4a2f1a'));
    c.fillRect(ox + 1, 17, 30, 13, hex('#7fae5b'));
    c.fillRect(ox + 9, 18, 13, 7, hex('#2b2620'));
    c.fillRect(ox + 10, 19, 11, 5, hex('#f4f0e6'));
    c.fillRect(ox + 12, 19, 3, 3, hex('#2b2620'));
    c.fillRect(ox + 17, 21, 3, 2, hex('#2b2620'));
    c.fillRect(ox + 21, 17, 4, 4, hex('#d8a894'));
    for (const x of [10, 19]) c.fillRect(ox + x, 24, 2, 3, hex('#2b2620'));
    c.fillRect(ox + 1, 27, 30, 1, hex('#8b5a2b'));
    for (let x = 2; x < 31; x += 6) c.fillRect(ox + x, 25, 2, 5, hex('#8b5a2b'));
  },
  fishery: (c, ox) => {
    // A hut on a jetty with a boat.
    c.fillRect(ox + 1, 18, 21, 3, hex('#6b4a2b'));
    for (const x of [3, 11, 19]) c.fillRect(ox + x, 20, 2, 8, hex('#4a2f1a'));
    c.fillRect(ox + 4, 9, 13, 10, hex('#2b2620'));
    c.fillRect(ox + 5, 10, 11, 8, hex('#7fa3b8'));
    c.fillTriangle(ox + 2, 10, ox + 10, 3, ox + 19, 10, hex('#8c3b3b'));
    c.fillRect(ox + 9, 12, 4, 6, hex('#4a2f1a'));
    c.fillTriangle(ox + 18, 23, ox + 31, 23, ox + 25, 30, hex('#2b2620'));
    c.fillRect(ox + 19, 23, 11, 3, hex('#c8955a'));
    c.fillRect(ox + 24, 12, 1, 11, hex('#2b2620'));
    c.fillTriangle(ox + 25, 13, ox + 30, 20, ox + 25, 21, hex('#f1ecdc'));
  },
  apiary: (c, ox) => {
    // Three hives between flowers, and bees.
    c.fillRect(ox + 1, 20, 30, 10, hex('#7fae5b'));
    for (const [x, y] of [
      [3, 14],
      [12, 11],
      [21, 14],
    ] as const) {
      c.fillRect(ox + x, y, 9, 13, hex('#2b2620'));
      c.fillRect(ox + x + 1, y + 1, 7, 5, hex('#f2d98a'));
      c.fillRect(ox + x + 1, y + 7, 7, 5, hex('#e0b45a'));
      c.fillRect(ox + x - 1, y - 2, 11, 3, hex('#8a97a0'));
      c.fillRect(ox + x + 3, y + 10, 3, 1, hex('#2b2620'));
    }
    for (const [x, y] of [
      [6, 6],
      [17, 3],
      [26, 8],
      [22, 5],
    ] as const) {
      c.fillRect(ox + x, y, 3, 2, hex('#ffd23c'));
      c.set(ox + x + 1, y, hex('#1b1a12'));
      c.set(ox + x + 1, y - 1, hex('#eeeeee'));
    }
    for (const [x, colour] of [
      [4, '#c4513c'],
      [11, '#f4f0e6'],
      [19, '#b86ac9'],
      [27, '#c4513c'],
    ] as const) {
      c.fillRect(ox + x, 28, 2, 2, hex(colour));
    }
  },
  power_station: (c, ox) => {
    // A hall with two chimneys and a flash.
    for (const x of [18, 25]) {
      c.fillRect(ox + x, 5, 5, 20, hex('#2b2620'));
      c.fillRect(ox + x + 1, 6, 3, 19, hex('#a35240'));
      c.fillRect(ox + x + 1, 8, 3, 2, hex('#f1ecdc'));
      c.fillCircle(ox + x + 3, 2, 2.5, hex('#d8d8d8', 190));
    }
    c.fillRect(ox + 1, 14, 30, 15, hex('#2b2620'));
    c.fillRect(ox + 2, 15, 28, 13, hex('#7a8085'));
    c.fillRect(ox + 2, 15, 28, 2, hex('#a4abb0'));
    for (const x of [18, 22, 26]) c.fillRect(ox + x, 20, 2, 5, hex('#f7c331'));
    c.fillTriangle(ox + 11, 17, ox + 5, 23, ox + 10, 23, hex('#ffd23c'));
    c.fillTriangle(ox + 8, 27, ox + 14, 21, ox + 9, 21, hex('#ffd23c'));
  },
  railway_station: (c, ox) => {
    // A station with a clock behind its track.
    c.fillRect(ox + 3, 11, 26, 12, hex('#2b2620'));
    c.fillRect(ox + 4, 12, 24, 10, hex('#c98a5c'));
    c.fillTriangle(ox + 1, 12, ox + 16, 5, ox + 31, 12, hex('#46523a'));
    c.fillCircle(ox + 16, 9, 4, hex('#2b2620'));
    c.fillCircle(ox + 16, 9, 3, hex('#f1ecdc'));
    c.fillRect(ox + 16, 7, 1, 3, hex('#2b2620'));
    c.fillRect(ox + 16, 9, 2, 1, hex('#2b2620'));
    c.fillRect(ox + 13, 15, 6, 7, hex('#4a2f1a'));
    for (const x of [6, 23]) c.fillRect(ox + x, 15, 4, 4, hex('#5b86a8'));
    for (let x = 1; x < 31; x += 4) c.fillRect(ox + x, 24, 2, 6, hex('#5a3620'));
    for (const y of [25, 28]) c.fillRect(ox, y, 32, 1, hex('#b9c0c6'));
  },
  customs_house: (c, ox) => {
    // An office with a barrier across the road.
    c.fillRect(ox + 2, 9, 16, 16, hex('#2b2620'));
    c.fillRect(ox + 3, 10, 14, 14, hex('#e0cfa6'));
    c.fillTriangle(ox, 10, ox + 10, 3, ox + 20, 10, hex('#3d5a80'));
    c.fillRect(ox + 5, 13, 4, 4, hex('#5b86a8'));
    c.fillRect(ox + 11, 14, 4, 10, hex('#4a2f1a'));
    c.fillRect(ox, 25, 32, 5, hex('#8a8580'));
    c.fillRect(ox + 19, 18, 3, 10, hex('#2b2620'));
    for (let i = 0; i < 6; i++) {
      c.fillRect(ox + 20 + i * 2, 17 - i, 2, 3, hex(i % 2 === 0 ? '#c4513c' : '#f1ecdc'));
    }
  },
  museum: (c, ox) => {
    // A dome between two wings, with banners.
    c.fillCircle(ox + 16, 11, 8, hex('#2b2620'));
    c.fillCircle(ox + 16, 11, 7, hex('#6fa08c'));
    c.fillRect(ox + 15, 1, 2, 4, hex('#d9b45a'));
    c.fillRect(ox + 1, 13, 30, 16, hex('#2b2620'));
    c.fillRect(ox + 2, 14, 28, 14, hex('#e8e2d0'));
    c.fillRect(ox + 2, 14, 28, 2, hex('#c9bfa8'));
    for (const x of [11, 15, 19]) c.fillRect(ox + x, 17, 2, 9, hex('#a89f88'));
    for (const x of [4, 24]) {
      c.fillRect(ox + x, 17, 4, 7, hex('#c4513c'));
      c.fillRect(ox + x + 1, 19, 2, 2, hex('#f2c94c'));
    }
    c.fillRect(ox + 9, 26, 14, 2, hex('#a89f88'));
  },
  field_hospital: (c, ox) => {
    // A white tent with a red cross.
    c.fillTriangle(ox, 28, ox + 16, 4, ox + 32, 28, hex('#2b2620'));
    c.fillTriangle(ox + 2, 27, ox + 16, 6, ox + 30, 27, hex('#f4f0e6'));
    c.fillTriangle(ox + 16, 6, ox + 30, 27, ox + 20, 27, hex('#d5d0c2'));
    c.fillRect(ox + 1, 27, 30, 2, hex('#2b2620'));
    c.fillRect(ox + 14, 12, 4, 10, hex('#c4302b'));
    c.fillRect(ox + 11, 15, 10, 4, hex('#c4302b'));
    c.fillTriangle(ox + 13, 27, ox + 16, 23, ox + 19, 27, hex('#4a3424'));
  },
  scrapyard: (c, ox) => {
    // A heap of metal under a crane, behind a fence.
    c.fillCircle(ox + 11, 21, 9, hex('#2b2620'));
    c.fillCircle(ox + 11, 21, 8, hex('#7a7570'));
    for (const [x, y, colour] of [
      [5, 21, '#a35240'],
      [10, 18, '#9aa3ad'],
      [14, 22, '#d97a3a'],
      [8, 24, '#4a4f55'],
    ] as const) {
      c.fillRect(ox + x, y, 4, 3, hex(colour));
    }
    c.fillRect(ox + 25, 4, 3, 25, hex('#2b2620'));
    c.fillRect(ox + 11, 4, 17, 3, hex('#d9a441'));
    c.fillRect(ox + 12, 7, 1, 6, hex('#2b2620'));
    c.fillRect(ox + 10, 12, 5, 3, hex('#c4302b'));
    c.fillRect(ox + 23, 21, 7, 8, hex('#d9a441'));
    c.fillRect(ox + 24, 22, 3, 3, hex('#5b86a8'));
    c.fillRect(ox + 1, 28, 30, 2, hex('#5a3620'));
  },
  radio_tower: (c, ox) => {
    // A mast with waves, and a hut at its foot.
    for (let y = 6; y < 28; y++) {
      const half = Math.floor((y - 4) / 4);
      c.fillRect(ox + 14 - half, y, 2, 1, hex('#2b2620'));
      c.fillRect(ox + 15 + half, y, 2, 1, hex('#2b2620'));
      if (y % 5 === 0) c.fillRect(ox + 14 - half, y, 2 * half + 3, 1, hex('#c4513c'));
    }
    c.fillCircle(ox + 15.5, 5, 2, hex('#c4302b'));
    for (const [d, h] of [
      [5, 4],
      [9, 8],
    ] as const) {
      c.fillRect(ox + 15 - d, 5 - h / 2, 1, h, hex('#f1ecdc'));
      c.fillRect(ox + 15 + d, 5 - h / 2, 1, h, hex('#f1ecdc'));
    }
    c.fillRect(ox + 19, 21, 11, 8, hex('#2b2620'));
    c.fillRect(ox + 20, 22, 9, 6, hex('#8a97a0'));
    c.fillRect(ox + 23, 24, 3, 4, hex('#4a3424'));
  },
  film_studio: (c, ox) => {
    // A round hall with a clapperboard on it.
    c.fillCircle(ox + 16, 16, 14, hex('#2b2620'));
    c.fillCircle(ox + 16, 16, 13, hex('#b9a58a'));
    c.fillRect(ox + 2, 16, 28, 14, hex('#2b2620'));
    c.fillRect(ox + 3, 16, 26, 13, hex('#b9a58a'));
    c.fillRect(ox + 8, 14, 16, 12, hex('#1b1a12'));
    for (let i = 0; i < 4; i++) c.fillRect(ox + 8 + i * 4, 11, 2, 3, hex('#1b1a12'));
    for (let i = 0; i < 4; i++) c.fillRect(ox + 10 + i * 4, 11, 2, 3, hex('#f1ecdc'));
    c.fillTriangle(ox + 13, 16, ox + 13, 24, ox + 20, 20, hex('#f2c94c'));
  },
  clock_tower: (c, ox) => {
    // As tall as the tile, with a golden face.
    c.fillRect(ox + 9, 8, 14, 23, hex('#2b2620'));
    c.fillRect(ox + 10, 9, 12, 21, hex('#d8c9a0'));
    c.fillTriangle(ox + 8, 8, ox + 16, 0, ox + 24, 8, hex('#3d5a80'));
    c.fillCircle(ox + 16, 14, 5.5, hex('#2b2620'));
    c.fillCircle(ox + 16, 14, 4.5, hex('#f7e7b0'));
    c.fillRect(ox + 16, 11, 1, 4, hex('#2b2620'));
    c.fillRect(ox + 16, 14, 3, 1, hex('#2b2620'));
    for (const y of [21, 25]) {
      for (const x of [12, 18]) c.fillRect(ox + x, y, 2, 3, hex('#4a3424'));
    }
    c.fillRect(ox + 6, 28, 20, 3, hex('#2b2620'));
    c.fillRect(ox + 7, 29, 18, 1, hex('#a89f88'));
  },
  keep: (c, ox) => {
    // A square tower with battlements, a barred gate and a flag.
    for (const x of [4, 10, 16, 22]) c.fillRect(ox + x, 4, 6, 6, hex('#2b2620'));
    c.fillRect(ox + 4, 8, 24, 22, hex('#2b2620'));
    for (const x of [5, 11, 17, 23]) c.fillRect(ox + x, 5, 4, 5, hex('#9aa0a4'));
    c.fillRect(ox + 5, 9, 22, 3, hex('#9aa0a4'));
    c.fillRect(ox + 6, 13, 20, 16, hex('#7a8085'));
    c.fillRect(ox + 21, 13, 5, 16, hex('#63686d'));
    for (const x of [9, 22]) c.fillRect(ox + x, 15, 1, 5, hex('#2b2620'));
    c.fillRect(ox + 12, 19, 8, 10, hex('#2b2620'));
    for (const x of [13, 15, 17]) c.fillRect(ox + x, 20, 1, 9, hex('#d9a441'));
    c.fillRect(ox + 15, 0, 1, 5, hex('#2b2620'));
    c.fillRect(ox + 16, 0, 6, 3, hex('#c4513c'));
  },
  recovery_centre: (c, ox) => {
    // A heap of waste with a crane over it, behind a low wall.
    c.fillTriangle(ox + 1, 28, ox + 11, 10, ox + 22, 28, hex('#2b2620'));
    c.fillTriangle(ox + 3, 27, ox + 11, 12, ox + 20, 27, hex('#6f6a4f'));
    for (const [x, y, colour] of [
      [9, 16, '#c4513c'],
      [12, 20, '#8a97a0'],
      [7, 22, '#c8955a'],
      [14, 24, '#7fae5b'],
      [10, 25, '#3d5a80'],
    ] as const) {
      c.fillRect(ox + x, y, 3, 2, hex(colour));
    }
    c.fillRect(ox + 24, 4, 4, 25, hex('#2b2620'));
    c.fillRect(ox + 25, 5, 2, 23, hex('#f2c94c'));
    c.fillRect(ox + 10, 3, 18, 3, hex('#2b2620'));
    c.fillRect(ox + 11, 4, 16, 1, hex('#f2c94c'));
    c.fillRect(ox + 11, 6, 1, 3, hex('#2b2620'));
    c.fillRect(ox + 1, 27, 30, 4, hex('#2b2620'));
    c.fillRect(ox + 2, 28, 28, 2, hex('#9aa0a4'));
  },
  warehouse: (c, ox) => {
    // A wide hall with a rolling door, and crates in front of it.
    c.fillRect(ox + 1, 11, 30, 18, hex('#2b2620'));
    c.fillRect(ox + 2, 12, 28, 16, hex('#8a97a0'));
    c.fillTriangle(ox, 12, ox + 16, 3, ox + 32, 12, hex('#4a5a66'));
    c.fillRect(ox + 8, 15, 14, 13, hex('#2b2620'));
    for (let y = 16; y < 27; y += 2) c.fillRect(ox + 9, y, 12, 1, hex('#c9ced2'));
    for (const [x, y] of [
      [22, 22],
      [26, 22],
      [24, 17],
    ] as const) {
      c.fillRect(ox + x, y, 6, 6, hex('#2b2620'));
      c.fillRect(ox + x + 1, y + 1, 4, 4, hex('#c8955a'));
    }
  },
  trading_post: (c, ox) => {
    // A market stall with a striped awning.
    for (const x of [4, 26]) c.fillRect(ox + x, 9, 2, 20, hex('#5a3620'));
    c.fillRect(ox + 2, 5, 28, 9, hex('#2b2620'));
    for (let i = 0; i < 7; i++) {
      c.fillRect(ox + 2 + i * 4, 6, 4, 7, hex(i % 2 === 0 ? '#c4513c' : '#f1ecdc'));
    }
    c.fillRect(ox + 3, 20, 26, 9, hex('#2b2620'));
    c.fillRect(ox + 4, 21, 24, 7, hex('#a8733f'));
    c.fillCircle(ox + 9, 18, 3, hex('#7fae5b'));
    c.fillCircle(ox + 16, 18, 3, hex('#f2c94c'));
    c.fillCircle(ox + 23, 18, 3, hex('#d97a3a'));
  },
  house: (c, ox) => {
    // Two cottages with smoke.
    for (const [x, y] of [
      [2, 15],
      [16, 12],
    ] as const) {
      c.fillRect(ox + x, y, 13, 29 - y, hex('#2b2620'));
      c.fillRect(ox + x + 1, y + 1, 11, 27 - y, hex('#e0cfa6'));
      c.fillTriangle(ox + x - 1, y + 1, ox + x + 6, y - 7, ox + x + 14, y + 1, hex('#8c3b3b'));
      c.fillRect(ox + x + 5, 22, 3, 6, hex('#4a3424'));
      c.fillRect(ox + x + 2, y + 3, 3, 3, hex('#5b86a8'));
    }
    c.fillCircle(ox + 27, 3, 2, hex('#d8d8d8', 200));
    c.fillCircle(ox + 24, 5, 1.5, hex('#d8d8d8', 160));
  },
  builders_hut: (c, ox) => {
    // A shed with a hammer on its door.
    c.fillRect(ox + 5, 13, 22, 16, hex('#2b2620'));
    c.fillRect(ox + 6, 14, 20, 14, hex('#8b5a2b'));
    for (const x of [10, 21]) c.fillRect(ox + x, 14, 1, 14, hex('#6b4a2b'));
    c.fillTriangle(ox + 3, 14, ox + 16, 6, ox + 29, 14, hex('#d9a441'));
    c.fillRect(ox + 12, 17, 8, 11, hex('#4a2f1a'));
    c.fillRect(ox + 15, 20, 2, 7, hex('#c8955a'));
    c.fillRect(ox + 13, 19, 6, 3, hex('#b9c0c6'));
  },
  outpost: (c, ox) => {
    // A wooden watchtower behind a palisade.
    for (const x of [10, 20]) c.fillRect(ox + x, 12, 2, 14, hex('#5a3620'));
    c.fillRect(ox + 8, 8, 16, 7, hex('#2b2620'));
    c.fillRect(ox + 9, 9, 14, 5, hex('#a8733f'));
    c.fillTriangle(ox + 6, 9, ox + 16, 2, ox + 26, 9, hex('#46523a'));
    c.fillRect(ox + 3, 22, 26, 7, hex('#2b2620'));
    for (let x = 4; x < 28; x += 4) c.fillRect(ox + x, 21, 3, 7, hex('#8b5a2b'));
  },
  bank: (c, ox) => {
    // A front with columns and a coin in the gable.
    c.fillTriangle(ox + 2, 12, ox + 16, 3, ox + 30, 12, hex('#2b2620'));
    c.fillRect(ox + 3, 12, 26, 17, hex('#2b2620'));
    c.fillRect(ox + 4, 13, 24, 3, hex('#d8d2c0'));
    for (const x of [5, 11, 18, 24]) c.fillRect(ox + x, 16, 3, 10, hex('#e8e2d0'));
    c.fillRect(ox + 4, 26, 24, 2, hex('#d8d2c0'));
    c.fillCircle(ox + 16, 9, 2.5, hex('#f2c94c'));
  },
  watchtower: (c, ox) => {
    // A tall stone tower with a slit to shoot from.
    c.fillRect(ox + 10, 9, 12, 20, hex('#2b2620'));
    c.fillRect(ox + 11, 10, 10, 18, hex('#a8a49c'));
    c.fillRect(ox + 8, 4, 16, 8, hex('#2b2620'));
    c.fillRect(ox + 9, 5, 14, 6, hex('#8a8580'));
    for (const x of [8, 14, 20]) c.fillRect(ox + x, 1, 4, 4, hex('#2b2620'));
    c.fillRect(ox + 12, 7, 8, 2, hex('#2b2620'));
    for (const y of [15, 21]) c.fillRect(ox + 15, y, 2, 3, hex('#2b2620'));
  },
  bunker: (c, ox) => {
    // A low concrete dome with a gun in its slit.
    c.fillCircle(ox + 16, 23, 13, hex('#2b2620'));
    c.fillCircle(ox + 16, 23, 12, hex('#9aa0a4'));
    c.fillRect(ox + 1, 24, 30, 7, hex('#2b2620'));
    c.fillRect(ox + 2, 25, 28, 5, hex('#7a8085'));
    c.fillRect(ox + 8, 18, 16, 4, hex('#2b2620'));
    c.fillRect(ox + 20, 19, 11, 2, hex('#4a4f55'));
  },
};
const CONSTRUCTION_FRAME = 'under_construction';
buildingPainters[CONSTRUCTION_FRAME] = (c, ox) => {
  c.fillRect(ox + 4, 26, 24, 3, hex('#6b4a2b'));
  for (const x of [5, 15, 25]) c.fillRect(ox + x, 6, 2, 22, hex('#c8955a'));
  for (const y of [8, 17]) c.fillRect(ox + 4, y, 24, 2, hex('#a8733f'));
};
ensureSheet(
  'buildings',
  'buildings/buildings.png',
  TILE,
  [...ids(BUILDING_DEFINITIONS), CONSTRUCTION_FRAME],
  (c, ox, id) => painterFor(buildingPainters, 'building', id)(c, ox),
);

// --- Armies: a crowd that grows with the tier, standing on the army's position. ---
// Light grey, because the client gives armies and builders the colour of their owner.
const CLOTH = '#f4f4f4';
const SHADE = '#b4b4b4';
const SKIN = '#d8d8d8';
/** Six pixels wide and nine high, facing the viewer. */
const paintSoldier = (armySheet: PixelCanvas, ox: number, x: number, y: number) => {
  const rect = (dx: number, dy: number, w: number, h: number, colour: Rgba) =>
    armySheet.fillRect(ox + x + dx, y + dy, w, h, colour);
  rect(1, 0, 4, 9, INK); // Outline.
  rect(0, 3, 6, 4, INK);
  rect(2, 1, 2, 1, hex(CLOTH)); // Helmet, face, body with arms, legs.
  rect(2, 2, 2, 1, hex(SKIN));
  rect(1, 4, 4, 2, hex(CLOTH));
  rect(2, 6, 2, 1, hex(SHADE));
};
const paintFlag = (armySheet: PixelCanvas, ox: number, x: number, w: number, h: number) => {
  armySheet.fillRect(ox + x, 0, 2, 18, INK);
  armySheet.fillRect(ox + x + 1, 0, w + 2, h + 2, INK);
  armySheet.fillRect(ox + x + 2, 1, w, h, hex(CLOTH));
  armySheet.fillRect(ox + x + 2, h - 1, w, 2, hex(SHADE));
};
/** Soldiers in each row from back to front, and flags behind them: [x, width, height]. */
const armyPictures: Record<string, { rows: number[]; flags?: [number, number, number][] }> = {
  team: { rows: [2] },
  squad: { rows: [2, 2] },
  platoon: { rows: [3, 3], flags: [[14, 7, 5]] },
  company: { rows: [3, 4, 3], flags: [[14, 10, 7]] },
  battalion: {
    rows: [4, 5, 4],
    flags: [
      [4, 8, 6],
      [18, 8, 6],
    ],
  },
  brigade: {
    rows: [5, 4, 5, 4],
    flags: [
      [2, 6, 5],
      [12, 6, 5],
      [22, 6, 5],
    ],
  },
  division: { rows: [5, 4, 5, 4], flags: [[4, 21, 8]] },
  corps: {
    rows: [5, 4, 5, 4],
    flags: [
      [0, 13, 8],
      [16, 13, 8],
    ],
  },
};
ensureSheet(
  'armies',
  'armies/armies.png',
  TILE,
  ids(ARMY_TIER_DEFINITIONS).map((id) => `army_${id}`),
  (c, ox, frame) => {
    const picture = painterFor(armyPictures, 'army tier', frame.replace('army_', ''));
    picture.flags?.forEach(([x, w, h]) => paintFlag(c, ox, x, w, h));
    picture.rows.forEach((n, row) => {
      const step = n > 4 ? 6 : n > 2 ? 7 : 9;
      const left = Math.floor((TILE - (n - 1) * step - 6) / 2);
      const top = 21 - (picture.rows.length - 1 - row) * (picture.rows.length > 2 ? 4 : 8);
      for (let i = 0; i < n; i++) paintSoldier(c, ox, left + i * step, top);
    });
  },
);

// --- Builders: a person with a helmet and a hammer (facing right) ---
const builderPoses = ['stand', 'walk', 'work'] as const;
ensureSheet(
  'builders',
  'builders/builders.png',
  ICON,
  builderPoses.map((pose) => `builder_${pose}`),
  (c, ox, frame) => {
    const pose = frame.replace('builder_', '');
    const rect = (x: number, y: number, w: number, h: number, colour: string) =>
      c.fillRect(ox + x, y, w, h, hex(colour));
    c.fillRect(ox + 4, 1, 7, 13, INK); // Outline.
    rect(5, 2, 5, 2, CLOTH);
    rect(5, 4, 5, 2, SKIN);
    rect(5, 6, 5, 5, CLOTH);
    rect(5, 9, 5, 1, '#505050');
    for (const x of pose === 'walk' ? [3, 9] : [5, 8]) {
      c.fillRect(ox + x - 1, 11, 4, 5, INK);
      rect(x, 11, 2, 4, '#808080');
    }
    // An arm with a hammer, raised or striking.
    if (pose === 'work') {
      rect(10, 8, 3, 1, SKIN);
      rect(13, 8, 1, 3, '#606060');
      rect(12, 11, 3, 2, SHADE);
    } else {
      rect(10, 6, 2, 1, SKIN);
      rect(12, 3, 1, 5, '#606060');
      rect(11, 2, 3, 2, SHADE);
    }
  },
);

// --- Convoys: a covered cart behind a horse (facing right) ---
ensureSheet('convoys', 'convoys/convoys.png', TILE, ['convoy'], (c, ox) => {
  // The canvas over the load gets the colour of the owner.
  c.fillCircle(ox + 10, 15, 9, INK);
  c.fillCircle(ox + 10, 15, 8, hex(CLOTH));
  c.fillRect(ox + 1, 16, 19, 8, INK);
  c.fillRect(ox + 2, 17, 17, 5, hex('#8a8a8a'));
  for (const x of [6, 10, 14]) c.fillRect(ox + x, 8, 1, 9, hex(SHADE));
  for (const x of [5, 15]) {
    c.fillCircle(ox + x, 25, 4, INK);
    c.fillCircle(ox + x, 25, 2.5, hex('#a0a0a0'));
    c.fillCircle(ox + x, 25, 1, INK);
  }
  c.fillRect(ox + 19, 20, 4, 1, INK);
  c.fillRect(ox + 21, 17, 9, 6, INK); // The horse.
  c.fillRect(ox + 22, 18, 7, 4, hex('#707070'));
  c.fillRect(ox + 27, 11, 4, 8, INK);
  c.fillRect(ox + 28, 12, 2, 7, hex('#707070'));
  c.fillRect(ox + 29, 13, 3, 3, INK);
  for (const x of [22, 25, 28]) c.fillRect(ox + x, 22, 2, 7, INK);
});

// --- Battle markers: crossed swords on a red disc, and a gravestone ---
const battlePainters: Record<string, IconPainter> = {
  battle: (c, ox) => {
    c.fillCircle(ox + 16, 16, 15, INK);
    c.fillCircle(ox + 16, 16, 13, hex('#a83a2a'));
    for (let n = 0; n < 18; n++) {
      for (const [x, colour] of [
        [6 + n, INK],
        [7 + n, hex('#f1ecdc')],
      ] as const) {
        const width = colour === INK ? 4 : 2;
        c.fillRect(ox + x, 6 + n, width, 1, colour);
        c.fillRect(ox + TILE - x - width, 6 + n, width, 1, colour);
      }
    }
    for (let n = 0; n < 6; n++) {
      c.fillRect(ox + 6 + n, 19 + n, 2, 2, hex('#d9b45a'));
      c.fillRect(ox + 24 - n, 19 + n, 2, 2, hex('#d9b45a'));
    }
  },
  grave: (c, ox) => {
    c.fillCircle(ox + 16, 27, 11, INK); // The mound, cut off by the ground below.
    c.fillCircle(ox + 16, 27, 10, hex('#6b4a2b'));
    c.fillRect(ox, 30, TILE, 2, hex('#000000', 0));
    c.fillCircle(ox + 16, 11, 9, INK);
    c.fillRect(ox + 7, 11, 19, 16, INK);
    c.fillCircle(ox + 16, 11, 8, hex('#aab0ab'));
    c.fillRect(ox + 8, 11, 17, 15, hex('#aab0ab'));
    c.fillRect(ox + 22, 9, 3, 17, hex('#868d88'));
    c.fillRect(ox + 15, 7, 3, 13, hex('#4a504c'));
    c.fillRect(ox + 11, 10, 11, 3, hex('#4a504c'));
    for (const x of [3, 6, 26, 29]) c.fillRect(ox + x, 25, 1, 5, hex('#93c26b'));
  },
};
ensureSheet('battles', 'battles/battles.png', TILE, ['battle', 'grave'], (c, ox, id) =>
  painterFor(battlePainters, 'battle marker', id)(c, ox),
);

// --- Trophies ---
const trophyPainters: Record<string, (c: PixelCanvas, ox: number) => void> = {
  victory_medal: (c, ox) => {
    c.fillTriangle(ox + 5, 1, ox + 15, 1, ox + 18, 17, INK);
    c.fillTriangle(ox + 26, 1, ox + 16, 1, ox + 13, 17, INK);
    c.fillTriangle(ox + 7, 2, ox + 14, 2, ox + 17, 15, hex('#c4513c'));
    c.fillTriangle(ox + 24, 2, ox + 17, 2, ox + 14, 15, hex('#5b86a8'));
    c.fillCircle(ox + 16, 21, 9, INK);
    c.fillCircle(ox + 16, 21, 8, hex('#d9b45a'));
    c.fillCircle(ox + 16, 21, 6, hex('#f2d98a'));
    // A star.
    c.fillTriangle(ox + 11, 19, ox + 21, 19, ox + 16, 25, hex('#a37d2c'));
    c.fillTriangle(ox + 12, 24, ox + 20, 24, ox + 16, 16, hex('#a37d2c'));
  },
  victory_cup: (c, ox) => {
    for (const x of [8, 24]) {
      c.fillCircle(ox + x, 9, 6, INK);
      c.fillCircle(ox + x, 9, 5, hex('#d9b45a'));
      c.fillCircle(ox + x, 9, 3, INK);
    }
    c.fillCircle(ox + 16, 13, 9, INK);
    c.fillRect(ox + 7, 2, 19, 11, INK);
    c.fillCircle(ox + 16, 13, 8, hex('#d9b45a'));
    c.fillRect(ox + 8, 3, 17, 10, hex('#d9b45a'));
    c.fillRect(ox + 10, 4, 3, 11, hex('#f7e7b0'));
    c.fillRect(ox + 21, 4, 3, 11, hex('#a37d2c'));
    c.fillRect(ox + 13, 21, 7, 5, INK);
    c.fillRect(ox + 14, 21, 5, 5, hex('#a37d2c'));
    c.fillRect(ox + 8, 25, 17, 6, INK);
    c.fillRect(ox + 9, 26, 15, 4, hex('#6b4a2b'));
  },
  captured_standard: (c, ox) => {
    c.fillRect(ox + 5, 1, 5, 30, INK);
    c.fillRect(ox + 6, 2, 3, 28, hex('#a8733f'));
    c.fillCircle(ox + 7, 3, 3, INK);
    c.fillCircle(ox + 7, 3, 2, hex('#f2d98a'));
    c.fillRect(ox + 9, 5, 20, 17, INK);
    c.fillRect(ox + 9, 6, 19, 15, hex('#7a4f9a'));
    c.fillRect(ox + 9, 11, 19, 5, hex('#e9dfc4'));
    // Torn edge and a hole.
    for (const y of [7, 13, 18]) c.fillRect(ox + 25, y, 4, 2, hex('#000000', 0));
    c.fillRect(ox + 15, 17, 3, 3, INK);
  },
};
ensureSheet('trophies', 'trophies/trophies.png', TILE, ids(TROPHY_DEFINITIONS), (c, ox, id) =>
  painterFor(trophyPainters, 'trophy', id)(c, ox),
);

// --- Manifest (client) ---
const written = `${JSON.stringify(manifest, null, 2)}\n`;
if (!existsSync(MANIFEST) || readFileSync(MANIFEST, 'utf8').replaceAll('\r\n', '\n') !== written) {
  writeFileSync(MANIFEST, written);
}

// --- Tiled tileset (for editing maps in Tiled) ---
const TILESET = resolve(ROOT, 'maps/alpha-world/terrain.tsj');
const tileset = {
  type: 'tileset',
  version: '1.10',
  tiledversion: '1.11.0',
  name: 'terrain',
  image: '../../apps/client/public/assets/tiles/terrain.png',
  imagewidth: TILE * TERRAIN_DEFINITIONS.length,
  imageheight: TILE,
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
};
if (!existsSync(TILESET)) {
  mkdirSync(dirname(TILESET), { recursive: true });
  writeFileSync(TILESET, `${JSON.stringify(tileset, null, 2)}\n`);
}

console.log('Placeholder assets written.');
