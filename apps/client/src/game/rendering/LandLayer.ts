import type * as Phaser from 'phaser';
import { CHUNK_SIZE, type TileBounds } from '@vanguard/shared';
import { playerColour } from '../colours';
import { overlaps } from '../map/area';
import { bordersOf, simplify, type BorderLine } from '../map/borders';
import { Land, zoneKey, type LandZone } from '../map/land';

const EDGE_KEY = 'land-edge';
const PAGE_KEY = 'land-tint';
/** Phaser's `FilterMode.LINEAR`. All other art is drawn with hard pixels. */
const LINEAR = 0;

const TINT_ALPHA = 0.13;
const LINE_ALPHA = 0.95;
/** In screen pixels, soft edges included. */
const LINE_WIDTH = 3;
/** The glow inside a border: in tiles, but never narrower than this on screen. */
const GLOW_WIDTH = 0.7;
const MIN_GLOW_PIXELS = 5;
/** How far a line may be off, in screen pixels. */
const TOLERANCE = 0.35;
/** Time to spend on new borders in each frame, in ms. */
const BUDGET_MS = 4;

/** Zones on a page of tints, each with a tile of its surroundings so that they blend. */
const SLOT = CHUNK_SIZE + 2;
const SLOTS_PER_SIDE = 15;
const PAGE_SIZE = SLOT * SLOTS_PER_SIDE;

interface Drawn {
  zone: LandZone;
  bounds: TileBounds;
  slot: number;
  tint: Phaser.GameObjects.Image;
  /** Worked out when they are first needed. */
  lines: BorderLine[] | null;
  /** One for each owner, for the level of zoom below. */
  meshes: Phaser.GameObjects.Mesh2D[];
  /** The level that the meshes are for; null if they are out of date. */
  level: number | null;
}

/**
 * The land of all players: a light tint, and borders in the colours of their
 * owners (spec 17.2).
 *
 * Each zone of the map is drawn by itself, and only again when land in or next
 * to it changes. Borders are strips of triangles that the graphics card draws together
 * with the pictures. They keep their width on screen, so they are made for a level of
 * zoom, with fewer points from further away. Only what is in view is made, a few
 * milliseconds at a time; until then the tint shows the land.
 */
export class LandLayer {
  private readonly drawn = new Map<string, Drawn>();
  private readonly pages: Phaser.Textures.CanvasTexture[] = [];
  private readonly freeSlots: number[] = [];
  private readonly waiting = new Set<Drawn>();
  private land = Land.NONE;
  private area: TileBounds | null = null;
  private level = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly tileSize: number,
    private readonly depth: { tint: number; lines: number },
  ) {
    this.makeEdge();
  }

  setLand(land: Land): void {
    const before = this.land;
    this.land = land;
    const changed = new Map<string, LandZone>();
    for (const zones of [before.zones, land.zones]) {
      for (const [key, zone] of zones) {
        if (before.zones.get(key) !== land.zones.get(key)) changed.set(key, zone);
      }
    }
    // What is drawn in a zone depends on a few tiles of those around it.
    const affected = new Set<string>();
    for (const { x, y } of changed.values()) {
      for (const dx of [-1, 0, 1])
        for (const dy of [-1, 0, 1]) affected.add(zoneKey(x + dx, y + dy));
    }
    const pages = new Set<number>();
    for (const key of affected) {
      const zone = land.zones.get(key);
      const drawn = this.drawn.get(key);
      if (!zone) {
        if (drawn) this.remove(key, drawn);
        continue;
      }
      const now = drawn ?? this.add(key, zone);
      now.zone = zone;
      now.lines = null;
      now.level = null;
      this.paint(now);
      pages.add(Math.floor(now.slot / SLOTS_PER_SIDE ** 2));
    }
    for (const page of pages) this.pages[page]!.refresh();
    this.updateVisible();
  }

  /** What is in view, in tiles; null if it is nearly everything. */
  setArea(area: TileBounds | null): void {
    this.area = area;
    this.updateVisible();
  }

  setZoom(zoom: number): void {
    // Half a step of doubling: the width of lines is never off by more than a fifth.
    const level = Math.round(Math.log2(zoom) * 2) / 2;
    if (level === this.level) return;
    this.level = level;
    this.updateVisible();
  }

  /** Makes what is missing, for a short time. Call it in every frame. */
  update(): void {
    if (this.waiting.size === 0) return;
    const end = performance.now() + BUDGET_MS;
    for (const drawn of this.waiting) {
      this.waiting.delete(drawn);
      this.build(drawn);
      if (performance.now() > end) return;
    }
  }

  private updateVisible(): void {
    this.waiting.clear();
    for (const drawn of this.drawn.values()) {
      const isVisible = !this.area || overlaps(drawn.bounds, this.area);
      drawn.tint.setVisible(isVisible);
      // Until there are new ones, the old ones are better than nothing.
      for (const mesh of drawn.meshes) mesh.setVisible(isVisible);
      if (isVisible && drawn.level !== this.level) this.waiting.add(drawn);
    }
  }

  private add(key: string, zone: LandZone): Drawn {
    const slot = this.freeSlots.pop() ?? this.addPage();
    const size = CHUNK_SIZE * this.tileSize;
    const texture = this.pages[Math.floor(slot / SLOTS_PER_SIDE ** 2)]!;
    const tint = this.scene.add
      .image(zone.x * size, zone.y * size, texture.key, slot)
      .setOrigin(0, 0)
      .setScale(this.tileSize)
      .setAlpha(TINT_ALPHA)
      .setDepth(this.depth.tint);
    const bounds = {
      x: zone.x * CHUNK_SIZE,
      y: zone.y * CHUNK_SIZE,
      width: CHUNK_SIZE,
      height: CHUNK_SIZE,
    };
    const drawn = { zone, bounds, slot, tint, lines: null, meshes: [], level: null };
    this.drawn.set(key, drawn);
    return drawn;
  }

  private remove(key: string, drawn: Drawn): void {
    drawn.tint.destroy();
    for (const mesh of drawn.meshes) mesh.destroy();
    this.freeSlots.push(drawn.slot);
    this.waiting.delete(drawn);
    this.drawn.delete(key);
  }

  /** Room for more zones. Returns a free slot; the others wait in `freeSlots`. */
  private addPage(): number {
    const key = `${PAGE_KEY}-${this.pages.length}`;
    this.scene.textures.remove(key);
    const page = this.scene.textures.createCanvas(key, PAGE_SIZE, PAGE_SIZE);
    if (!page) throw new Error('Could not create the tint of the land');
    page.setFilter(LINEAR);
    const first = this.pages.length * SLOTS_PER_SIDE ** 2;
    for (let i = SLOTS_PER_SIDE ** 2 - 1; i >= 0; i--) {
      const { x, y } = placeOf(i);
      page.add(first + i, 0, x + 1, y + 1, CHUNK_SIZE, CHUNK_SIZE);
      if (i > 0) this.freeSlots.push(first + i);
    }
    this.pages.push(page);
    return first;
  }

  /** One pixel for each tile. Smoothed, they end where the borders are. */
  private paint({ zone, slot }: Drawn): void {
    const { context } = this.pages[Math.floor(slot / SLOTS_PER_SIDE ** 2)]!;
    const pixels = context.createImageData(SLOT, SLOT);
    const colours = this.land.owners.map((o) => playerColour(o.colour));
    for (let i = 0; i < SLOT * SLOT; i++) {
      const x = zone.x * CHUNK_SIZE + (i % SLOT) - 1;
      const y = zone.y * CHUNK_SIZE + Math.floor(i / SLOT) - 1;
      const colour = colours[this.land.numberAt(x, y) - 1];
      if (colour === undefined) continue;
      pixels.data.set([colour >> 16, (colour >> 8) & 255, colour & 255, 255], i * 4);
    }
    const { x, y } = placeOf(slot % SLOTS_PER_SIDE ** 2);
    context.putImageData(pixels, x, y);
  }

  private build(drawn: Drawn): void {
    for (const mesh of drawn.meshes) mesh.destroy();
    drawn.lines ??= bordersOf(this.land, drawn.zone);
    drawn.level = this.level;
    /** Screen pixels in a tile. */
    const pixels = 2 ** this.level * this.tileSize;
    const width = LINE_WIDTH / pixels;
    const glow = Math.max(GLOW_WIDTH, MIN_GLOW_PIXELS / pixels);
    const byOwner = new Map<number, Strips>();
    for (const { owner, points } of drawn.lines) {
      const strips = byOwner.get(owner) ?? new Strips(drawn.bounds, this.tileSize);
      byOwner.set(owner, strips);
      const line = simplify(points, TOLERANCE / pixels);
      strips.add(line, glow, GLOW_U);
      strips.add(line, width, LINE_U);
    }
    const { x, y } = drawn.bounds;
    drawn.meshes = [...byOwner].map(([owner, { vertices, indices }]) => {
      const mesh = this.scene.add.mesh2d(
        x * this.tileSize,
        y * this.tileSize,
        EDGE_KEY,
        vertices,
        indices,
        // The graphics card counts the rows of a picture from the bottom.
        true,
      );
      // The triangles are in pairs already.
      mesh.indicesOrdered = indices;
      mesh.useOrderedIndices = true;
      return mesh
        .setTint(playerColour(this.land.owners[owner - 1]!.colour))
        .setAlpha(LINE_ALPHA)
        .setDepth(this.depth.lines);
    });
  }

  /** What is across a border, from the edge of the land (top) to its inside: a line, and a glow that fades. */
  private makeEdge(): void {
    this.scene.textures.remove(EDGE_KEY);
    const texture = this.scene.textures.createCanvas(EDGE_KEY, 16, 64);
    if (!texture) throw new Error('Could not create the picture of borders');
    const paint = (x: number, stops: readonly (readonly [number, number])[]) => {
      const gradient = texture.context.createLinearGradient(0, 0, 0, 64);
      for (const [at, alpha] of stops) gradient.addColorStop(at, `rgba(255, 255, 255, ${alpha})`);
      texture.context.fillStyle = gradient;
      texture.context.fillRect(x, 0, 8, 64);
    };
    paint(0, [
      [0, 0],
      [0.3, 1],
      [0.7, 1],
      [1, 0],
    ]);
    paint(8, [
      [0, 0.4],
      [1, 0],
    ]);
    texture.refresh();
    texture.setFilter(LINEAR);
  }
}

/** Where the two halves of the edge picture are, from 0 to 1. */
const LINE_U = 0.25;
const GLOW_U = 0.75;

const placeOf = (slot: number) => ({
  x: (slot % SLOTS_PER_SIDE) * SLOT,
  y: Math.floor(slot / SLOTS_PER_SIDE) * SLOT,
});

/** Strips along borders, as the vertices and triangles of a mesh. */
class Strips {
  readonly vertices: number[] = [];
  readonly indices: number[] = [];

  constructor(
    private readonly origin: { x: number; y: number },
    private readonly tileSize: number,
  ) {}

  /** From the line inwards, `width` tiles wide. */
  add(
    line: readonly { x: number; y: number; nx: number; ny: number }[],
    width: number,
    u: number,
  ): void {
    const { origin, tileSize: t } = this;
    line.forEach(({ x, y, nx, ny }, i) => {
      const first = this.vertices.length / 4;
      const [vx, vy] = [(x - origin.x) * t, (y - origin.y) * t];
      this.vertices.push(vx, vy, u, 0, vx + nx * width * t, vy + ny * width * t, u, 1);
      if (i === 0) return;
      const [a, b, c, d] = [first - 2, first - 1, first, first + 1];
      this.indices.push(a, b, c, 0, b, c, d, 0);
    });
  }
}
