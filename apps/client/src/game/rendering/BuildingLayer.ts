import * as Phaser from 'phaser';
import { CHUNK_SIZE, type TileBounds } from '@vanguard/shared';
import { CONSTRUCTION_FRAME, TEXTURES, type AssetManifest } from '../assets/manifest';
import type { MapBuilding, Period, TileCoordinate } from '../bridge';
import { overlaps } from '../map/area';

const BAR_COLOUR = { good: 0x7fc47a, low: 0xf2a33c, critical: 0xe0523c, repair: 0x9fc4e8 } as const;
const MIN_FLAG_PIXELS = 9;
const MIN_ALERT_PIXELS = 11;

/** The buildings of one chunk of the map. */
interface Group {
  bounds: TileBounds;
  buildings: Map<string, MapBuilding>;
  sprites: Map<string, Phaser.GameObjects.Image>;
  container: Phaser.GameObjects.Container;
  flags: Phaser.GameObjects.Graphics;
  /** The zoom the flags were drawn for; null if they have to be drawn again. */
  flagsAt: number | null;
}

const looks = (b: MapBuilding) => `${b.buildingType}/${b.underConstruction}/${b.colour}`;

/**
 * Buildings with their flags, bars and alerts. Only what has changed is drawn
 * again, and only the chunks in view are drawn at all.
 */
export class BuildingLayer {
  private readonly groups = new Map<number, Group>();
  private readonly groupOf = new Map<string, Group>();
  private readonly progress: Phaser.GameObjects.Graphics;
  private readonly alerts: Phaser.GameObjects.Graphics;
  private area: TileBounds | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly manifest: AssetManifest,
    private readonly depth: { buildings: number; flags: number; progress: number; alerts: number },
  ) {
    this.progress = scene.add.graphics().setDepth(depth.progress);
    this.alerts = scene.add.graphics().setDepth(depth.alerts);
  }

  setBuildings(buildings: readonly MapBuilding[]): void {
    const present = new Set(buildings.map((b) => b.id));
    for (const [id, group] of this.groupOf) if (!present.has(id)) this.remove(id, group);
    for (const b of buildings) this.put(b);
    this.redraw();
  }

  /** What is in view, in tiles; null to hide the buildings. */
  setArea(area: TileBounds | null): void {
    this.area = area;
    this.redraw();
  }

  private put(b: MapBuilding): void {
    let group = this.groupOf.get(b.id);
    const before = group?.buildings.get(b.id);
    if (!group || !before) {
      group = this.groupAt(b);
      this.groupOf.set(b.id, group);
    }
    group.buildings.set(b.id, b);
    if (before && looks(before) === looks(b)) return;
    group.flagsAt = null;
    group.sprites.get(b.id)?.destroy();
    group.sprites.delete(b.id);
    const frame =
      this.manifest.buildings.frames[b.underConstruction ? CONSTRUCTION_FRAME : b.buildingType];
    if (frame === undefined) return;
    const t = this.manifest.tileSize;
    const sprite = this.scene.add.image(
      (b.x + 0.5) * t,
      (b.y + 0.5) * t,
      TEXTURES.buildings,
      frame,
    );
    group.sprites.set(b.id, sprite);
    group.container.add(sprite);
  }

  private remove(id: string, group: Group): void {
    group.sprites.get(id)?.destroy();
    group.sprites.delete(id);
    group.buildings.delete(id);
    group.flagsAt = null;
    this.groupOf.delete(id);
  }

  private groupAt(tile: TileCoordinate): Group {
    const x = Math.floor(tile.x / CHUNK_SIZE);
    const y = Math.floor(tile.y / CHUNK_SIZE);
    const key = y * 100_000 + x;
    let group = this.groups.get(key);
    if (!group) {
      group = {
        bounds: { x: x * CHUNK_SIZE, y: y * CHUNK_SIZE, width: CHUNK_SIZE, height: CHUNK_SIZE },
        buildings: new Map(),
        sprites: new Map(),
        container: this.scene.add.container(0, 0).setDepth(this.depth.buildings),
        flags: this.scene.add.graphics().setDepth(this.depth.flags),
        flagsAt: null,
      };
      this.groups.set(key, group);
    }
    return group;
  }

  /** Call after zooming, too. */
  redraw(): void {
    const { zoom } = this.scene.cameras.main;
    for (const group of this.groups.values()) {
      const visible = this.isVisible(group);
      group.container.setVisible(visible);
      group.flags.setVisible(visible);
      if (visible && group.flagsAt !== zoom) this.drawFlags(group, zoom);
    }
  }

  private isVisible(group: Group): boolean {
    return !!this.area && overlaps(group.bounds, this.area);
  }

  /**
   * Flag in the owner's colour in each building's corner. It never gets smaller than
   * MIN_FLAG_PIXELS on screen, so buildings stay visible on the zoomed-out map,
   * and it also marks buildings that have no art yet.
   */
  private drawFlags(group: Group, zoom: number): void {
    group.flagsAt = zoom;
    const g = group.flags.clear();
    const t = this.manifest.tileSize;
    const size = Math.max(7, MIN_FLAG_PIXELS / zoom);
    const border = 1 / Math.min(1, zoom);
    for (const b of group.buildings.values()) {
      const right = (b.x + 1) * t - 1;
      const top = b.y * t + 1;
      g.fillStyle(0x1b1a12, 1).fillRect(right - size, top, size, size);
      g.fillStyle(b.colour, 1);
      g.fillRect(right - size + border, top + border, size - 2 * border, size - 2 * border);
    }
  }

  /** Construction and repairs in progress, and the health of damaged buildings, stacked. */
  drawProgress(now: number): void {
    this.progress.clear();
    this.alerts.clear();
    for (const group of this.groups.values()) {
      if (!this.isVisible(group)) continue;
      for (const b of group.buildings.values()) this.drawState(b, now);
    }
  }

  private drawState(b: MapBuilding, now: number): void {
    if (b.fullAt !== null && b.fullAt <= now) this.drawAlert(b);
    let row = 0;
    const project = (period: Period | null, colour: number) => {
      if (!period || now < period.startsAt) return; // Waits for a builder.
      const total = Math.max(1, period.completesAt - period.startsAt);
      this.drawBar(b, row++, (now - period.startsAt) / total, colour);
    };
    if (b.underConstruction) project(b.construction, BAR_COLOUR.good);
    project(b.repair, BAR_COLOUR.repair);
    if (b.health < 1) {
      const { good, low, critical } = BAR_COLOUR;
      this.drawBar(b, row, b.health, b.health > 0.6 ? good : b.health > 0.3 ? low : critical);
    }
  }

  /** A bar along the bottom of a tile. `row` counts upwards, `value` goes from 0 to 1. */
  private drawBar(tile: TileCoordinate, row: number, value: number, colour: number): void {
    const t = this.manifest.tileSize;
    const x = tile.x * t + 3;
    const y = (tile.y + 1) * t - 6 - row * 5;
    const g = this.progress;
    g.fillStyle(0x1b1a12, 0.9).fillRect(x, y, t - 6, 4);
    g.fillStyle(colour, 1);
    g.fillRect(x + 1, y + 1, (t - 8) * Phaser.Math.Clamp(value, 0, 1), 2);
  }

  /**
   * An amber "!" in the corner opposite the owner flag of a building whose
   * storage is full, because everything it produces from then on is lost.
   */
  private drawAlert(b: TileCoordinate): void {
    const g = this.alerts;
    const t = this.manifest.tileSize;
    const r = Math.max(12, MIN_ALERT_PIXELS / this.scene.cameras.main.zoom) / 2;
    const x = b.x * t + r;
    const y = (b.y + 1) * t - r;
    g.fillStyle(0x1b1a12, 1).fillCircle(x, y, r);
    g.fillStyle(0xf2a33c, 1).fillCircle(x, y, r * 0.84);
    g.fillStyle(0x1b1a12, 1);
    g.fillRect(x - r * 0.13, y - r * 0.55, r * 0.26, r * 0.65);
    g.fillRect(x - r * 0.13, y + r * 0.28, r * 0.26, r * 0.26);
  }
}
