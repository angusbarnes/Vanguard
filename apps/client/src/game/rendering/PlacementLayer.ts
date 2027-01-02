import type * as Phaser from 'phaser';
import { TEXTURES, type AssetManifest } from '../assets/manifest';
import type { MapMode, TileCoordinate } from '../bridge';
import type { Chunk, WorldMapData } from '../map/WorldMapData';

type Placing = Extract<MapMode, { kind: 'place' }>;

const SHADE_KEY = 'placement-shade';
/** Over tiles where the building cannot stand: ink blue, half transparent. */
const SHADE = [13, 18, 24, 150] as const;
const GOOD = 0x8fd694;
const BAD = 0xe5634f;
const REACH = 0xf2d58a;
/** What would become the player's land. */
const LAND = 0xffffff;

/**
 * Placing a building: everything outside the possible tiles is darkened, and
 * the building follows the pointer, or stands where the player put it.
 */
export class PlacementLayer {
  private readonly shade: Phaser.GameObjects.Image;
  private readonly marks: Phaser.GameObjects.Graphics;
  private readonly ghost: Phaser.GameObjects.Image;
  private readonly texture: Phaser.Textures.CanvasTexture;
  private placing: Placing | null = null;
  private hovered: TileCoordinate | null = null;
  /** The chunks that the shade shows already. */
  private painted = new Set<Chunk>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly manifest: AssetManifest,
    private readonly world: WorldMapData,
    depth: { shade: number; ghost: number },
  ) {
    // One pixel per tile, stretched over the map: far cheaper than thousands of rectangles.
    scene.textures.remove(SHADE_KEY);
    const texture = scene.textures.createCanvas(SHADE_KEY, world.width, world.height);
    if (!texture) throw new Error('Could not create the placement overlay');
    this.texture = texture;
    this.shade = scene.add
      .image(0, 0, SHADE_KEY)
      .setOrigin(0, 0)
      .setScale(manifest.tileSize)
      .setDepth(depth.shade)
      .setVisible(false);
    this.marks = scene.add.graphics().setDepth(depth.ghost);
    this.ghost = scene.add
      .image(0, 0, TEXTURES.buildings)
      .setDepth(depth.ghost + 1)
      .setVisible(false);
  }

  setPlacing(placing: Placing | null): void {
    const before = this.placing?.survey;
    if (placing?.buildingType !== this.placing?.buildingType) this.hovered = null;
    this.placing = placing;
    if (placing && placing.survey !== before) {
      this.painted.clear();
      this.texture.context.clearRect(0, 0, this.world.width, this.world.height);
      this.paint();
    }
    this.shade.setVisible(placing !== null);
    this.redraw();
  }

  setHovered(tile: TileCoordinate | null): void {
    this.hovered = tile;
    if (this.placing) this.redraw();
  }

  /** Call after zooming, too. */
  redraw(): void {
    const g = this.marks.clear();
    const tile = this.placing?.tile ?? this.hovered;
    this.ghost.setVisible(false);
    if (!this.placing || !tile) return;
    const t = this.manifest.tileSize;
    const zoom = this.scene.cameras.main.zoom;
    const x = (tile.x + 0.5) * t;
    const y = (tile.y + 0.5) * t;
    const possible = this.placing.survey.allows(tile);
    const colour = possible ? GOOD : BAD;
    if (possible && this.placing.reach !== null) {
      const r = this.placing.reach * t;
      g.fillStyle(REACH, 0.1).fillCircle(x, y, r);
      g.lineStyle(1.5 / zoom, REACH, 0.8).strokeCircle(x, y, r);
    }
    if (possible) {
      g.fillStyle(LAND, 0.3);
      for (const at of this.placing.survey.newLand(tile) ?? [])
        g.fillRect(at.x * t, at.y * t, t, t);
    }
    g.fillStyle(colour, 0.35).fillRect(tile.x * t, tile.y * t, t, t);
    g.lineStyle(3 / zoom, colour, 1).strokeRect(tile.x * t, tile.y * t, t, t);
    const frame = this.manifest.buildings.frames[this.placing.buildingType];
    if (frame === undefined) return;
    // Never smaller than a fingertip can place.
    this.ghost
      .setFrame(frame)
      .setPosition(x, y)
      .setScale(Math.max(1, 28 / t / zoom))
      .setAlpha(this.placing.tile ? 1 : 0.8)
      .setVisible(true);
  }

  /** Shades the chunks that have become known. Call when more of the map arrives. */
  paint(): void {
    if (!this.placing) return;
    let changed = false;
    for (const chunk of this.world.loadedChunks()) {
      if (this.painted.has(chunk)) continue;
      const allowed = this.placing.survey.chunk(chunk);
      if (!allowed) continue;
      const { x, y, width, height } = chunk.bounds;
      const pixels = this.texture.context.createImageData(width, height);
      for (let i = 0; i < allowed.length; i++) {
        if (!allowed[i]) pixels.data.set(SHADE, i * 4);
      }
      this.texture.context.putImageData(pixels, x, y);
      this.painted.add(chunk);
      changed = true;
    }
    if (changed || this.painted.size === 0) this.texture.refresh();
  }
}
