/**
 * Generates PLACEHOLDER art and the matching asset manifest and Tiled tileset.
 *
 *   pnpm assets:placeholder
 *
 * Outputs (files that already exist are skipped, so real art is never overwritten):
 *   apps/client/public/assets/tiles/terrain.png     one 32x32 tile per terrain
 *   apps/client/public/assets/icons/resources.png   one 16x16 icon per resource
 *   apps/client/public/assets/icons/items.png       one 16x16 icon per manufactured item
 *   apps/client/public/assets/icons/units.png       one 16x16 icon per unit type
 *   apps/client/public/assets/buildings/buildings.png  one 32x32 sprite per building + scaffold
 *   apps/client/public/assets/armies/armies.png     one 32x32 sprite per army tier, in grey
 *   apps/client/public/assets/builders/builders.png  16x16 people in three poses, in grey
 *   apps/client/public/assets/battles/battles.png   32x32 markers: a battle in progress, and a grave
 *   apps/client/public/assets/trophies/trophies.png  one 32x32 sprite per kind of trophy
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

// --- Item and unit icons ---
type IconPainter = (c: PixelCanvas, ox: number) => void;
const INK = hex('#1b1a12');

const itemPainters: Record<string, IconPainter> = {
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

const unitPainters: Record<string, IconPainter> = {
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
  tank: (c, ox) => {
    c.fillRect(ox, 9, 16, 6, INK);
    c.fillRect(ox + 1, 10, 14, 2, hex('#6d7a56'));
    for (const x of [2, 6, 10, 13]) c.fillRect(ox + x, 13, 2, 1, hex('#9aa597'));
    c.fillRect(ox + 3, 4, 8, 6, INK);
    c.fillRect(ox + 4, 5, 6, 4, hex('#82916a'));
    c.fillRect(ox + 10, 6, 6, 2, INK);
  },
};

/** Draws one icon per definition in a row and returns the frame of each. */
function writeIcons(
  file: string,
  kind: string,
  definitions: readonly { id: string }[],
  iconPainters: Record<string, IconPainter>,
): Record<string, number> {
  const sheet = new PixelCanvas(ICON * definitions.length, ICON);
  const frames: Record<string, number> = {};
  definitions.forEach(({ id }, i) => {
    const paint = iconPainters[id];
    if (!paint) throw new Error(`No placeholder painter for ${kind} "${id}"`);
    paint(sheet, i * ICON);
    frames[id] = i;
  });
  writePng(resolve(ROOT, 'apps/client/public/assets/icons', file), sheet);
  return frames;
}
const itemFrames = writeIcons('items.png', 'item', ITEM_DEFINITIONS, itemPainters);
const unitFrames = writeIcons('units.png', 'unit', UNIT_DEFINITIONS, unitPainters);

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
  outpost: (c, ox) => {
    // A wooden watchtower behind a palisade.
    for (const x of [10, 20]) c.fillRect(ox + x, 12, 2, 14, hex('#5a3620'));
    c.fillRect(ox + 8, 8, 16, 7, hex('#2b2620'));
    c.fillRect(ox + 9, 9, 14, 5, hex('#a8733f'));
    c.fillTriangle(ox + 6, 9, ox + 16, 2, ox + 26, 9, hex('#46523a'));
    c.fillRect(ox + 3, 22, 26, 7, hex('#2b2620'));
    for (let x = 4; x < 28; x += 4) c.fillRect(ox + x, 21, 3, 7, hex('#8b5a2b'));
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

// --- Armies: a crowd that grows with the tier, standing on the army's position. ---
// Light grey, because the client gives armies and builders the colour of their owner.
const CLOTH = '#f4f4f4';
const SHADE = '#b4b4b4';
const SKIN = '#d8d8d8';
const armySheet = new PixelCanvas(TILE * ARMY_TIER_DEFINITIONS.length, TILE);
/** Six pixels wide and nine high, facing the viewer. */
const paintSoldier = (ox: number, x: number, y: number) => {
  const rect = (dx: number, dy: number, w: number, h: number, colour: Rgba) =>
    armySheet.fillRect(ox + x + dx, y + dy, w, h, colour);
  rect(1, 0, 4, 9, INK); // Outline.
  rect(0, 3, 6, 4, INK);
  rect(2, 1, 2, 1, hex(CLOTH)); // Helmet, face, body with arms, legs.
  rect(2, 2, 2, 1, hex(SKIN));
  rect(1, 4, 4, 2, hex(CLOTH));
  rect(2, 6, 2, 1, hex(SHADE));
};
const paintFlag = (ox: number, x: number, w: number, h: number) => {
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
const armyFrames: Record<string, number> = {};
ARMY_TIER_DEFINITIONS.forEach(({ id }, i) => {
  const picture = armyPictures[id];
  if (!picture) throw new Error(`No placeholder picture for army tier "${id}"`);
  const ox = i * TILE;
  picture.flags?.forEach(([x, w, h]) => paintFlag(ox, x, w, h));
  picture.rows.forEach((n, row) => {
    const step = n > 4 ? 6 : n > 2 ? 7 : 9;
    const left = Math.floor((TILE - (n - 1) * step - 6) / 2);
    const top = 21 - (picture.rows.length - 1 - row) * (picture.rows.length > 2 ? 4 : 8);
    for (let c = 0; c < n; c++) paintSoldier(ox, left + c * step, top);
  });
  armyFrames[`army_${id}`] = i;
});
writePng(resolve(ROOT, 'apps/client/public/assets/armies/armies.png'), armySheet);

// --- Builders: a person with a helmet and a hammer (facing right) ---
const builderPoses = ['stand', 'walk', 'work'] as const;
const builderFrames: Record<string, number> = {};
const builderSheet = new PixelCanvas(ICON * builderPoses.length, ICON);
builderPoses.forEach((pose, frame) => {
  const ox = frame * ICON;
  const rect = (x: number, y: number, w: number, h: number, colour: string) =>
    builderSheet.fillRect(ox + x, y, w, h, hex(colour));
  builderSheet.fillRect(ox + 4, 1, 7, 13, INK); // Outline.
  rect(5, 2, 5, 2, CLOTH);
  rect(5, 4, 5, 2, SKIN);
  rect(5, 6, 5, 5, CLOTH);
  rect(5, 9, 5, 1, '#505050');
  for (const x of pose === 'walk' ? [3, 9] : [5, 8]) {
    builderSheet.fillRect(ox + x - 1, 11, 4, 5, INK);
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
  builderFrames[`builder_${pose}`] = frame;
});
writePng(resolve(ROOT, 'apps/client/public/assets/builders/builders.png'), builderSheet);

// --- Battle markers: crossed swords on a red disc, then a gravestone ---
const battleSheet = new PixelCanvas(TILE * 2, TILE);
battleSheet.fillCircle(16, 16, 15, INK);
battleSheet.fillCircle(16, 16, 13, hex('#a83a2a'));
for (let n = 0; n < 18; n++) {
  for (const [x, colour] of [
    [6 + n, INK],
    [7 + n, hex('#f1ecdc')],
  ] as const) {
    battleSheet.fillRect(x, 6 + n, colour === INK ? 4 : 2, 1, colour);
    battleSheet.fillRect(
      TILE - x - (colour === INK ? 4 : 2),
      6 + n,
      colour === INK ? 4 : 2,
      1,
      colour,
    );
  }
}
for (let n = 0; n < 6; n++) {
  battleSheet.fillRect(6 + n, 19 + n, 2, 2, hex('#d9b45a'));
  battleSheet.fillRect(24 - n, 19 + n, 2, 2, hex('#d9b45a'));
}
{
  const ox = TILE;
  battleSheet.fillCircle(ox + 16, 27, 11, INK); // The mound, cut off by the ground below.
  battleSheet.fillCircle(ox + 16, 27, 10, hex('#6b4a2b'));
  battleSheet.fillRect(ox, 30, TILE, 2, hex('#000000', 0));
  battleSheet.fillCircle(ox + 16, 11, 9, INK);
  battleSheet.fillRect(ox + 7, 11, 19, 16, INK);
  battleSheet.fillCircle(ox + 16, 11, 8, hex('#aab0ab'));
  battleSheet.fillRect(ox + 8, 11, 17, 15, hex('#aab0ab'));
  battleSheet.fillRect(ox + 22, 9, 3, 17, hex('#868d88'));
  battleSheet.fillRect(ox + 15, 7, 3, 13, hex('#4a504c'));
  battleSheet.fillRect(ox + 11, 10, 11, 3, hex('#4a504c'));
  for (const x of [3, 6, 26, 29]) battleSheet.fillRect(ox + x, 25, 1, 5, hex('#93c26b'));
}
writePng(resolve(ROOT, 'apps/client/public/assets/battles/battles.png'), battleSheet);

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
const trophySheet = new PixelCanvas(TILE * TROPHY_DEFINITIONS.length, TILE);
const trophyFrames: Record<string, number> = {};
TROPHY_DEFINITIONS.forEach(({ id }, i) => {
  const paint = trophyPainters[id];
  if (!paint) throw new Error(`No placeholder painter for trophy "${id}"`);
  paint(trophySheet, i * TILE);
  trophyFrames[id] = i;
});
writePng(resolve(ROOT, 'apps/client/public/assets/trophies/trophies.png'), trophySheet);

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
  items: {
    image: 'icons/items.png',
    frameWidth: ICON,
    frameHeight: ICON,
    frames: itemFrames,
  },
  units: {
    image: 'icons/units.png',
    frameWidth: ICON,
    frameHeight: ICON,
    frames: unitFrames,
  },
  buildings: {
    image: 'buildings/buildings.png',
    frameWidth: TILE,
    frameHeight: TILE,
    frames: buildingFrames,
  },
  armies: {
    image: 'armies/armies.png',
    frameWidth: TILE,
    frameHeight: TILE,
    frames: armyFrames,
  },
  builders: {
    image: 'builders/builders.png',
    frameWidth: ICON,
    frameHeight: ICON,
    frames: builderFrames,
  },
  battles: {
    image: 'battles/battles.png',
    frameWidth: TILE,
    frameHeight: TILE,
    frames: { battle: 0, grave: 1 },
  },
  trophies: {
    image: 'trophies/trophies.png',
    frameWidth: TILE,
    frameHeight: TILE,
    frames: trophyFrames,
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
