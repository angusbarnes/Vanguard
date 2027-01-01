import type * as Phaser from 'phaser';
import type { MapLink, MapMode, TileCoordinate } from '../bridge';
import { detailAt } from '../lod';
import { drawAim } from './aim';

type Linking = Extract<MapMode, { kind: 'link' }>;

/** Green is where goods go to, red is where they come from, blue goes by schedule. */
const COLOURS = { deliver: 0x7ccf7a, draw: 0xe5634f, schedule: 0x6fb2e8 } as const;
/** A place that cannot be chosen. */
const IMPOSSIBLE = 0xffffff;
const RANGE = 0xf2d58a;
const EDGE = 0x10151b;
/** Lines keep to their right, so that there and back can be told apart. In pixels of the map. */
const ASIDE = 3;

const same = (a: TileCoordinate | null, b: TileCoordinate) => a?.x === b.x && a.y === b.y;

/**
 * Which way goods go between the player's buildings: for the selected building
 * the stores that were chosen for it, and in the detail view everything. Also
 * the line to the pointer while a store is being chosen. The lines stand still,
 * so they are drawn only when something changes, all in one object.
 */
export class LinkLayer {
  private readonly lines: Phaser.GameObjects.Graphics;
  private readonly marks: Phaser.GameObjects.Graphics;
  private links: readonly MapLink[] = [];
  private selected: TileCoordinate | null = null;
  private showAll = false;
  private linking: Linking | null = null;
  private hovered: TileCoordinate | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly tileSize: number,
    depth: number,
  ) {
    this.lines = scene.add.graphics().setDepth(depth);
    this.marks = scene.add.graphics().setDepth(depth);
  }

  setLinks(links: readonly MapLink[]): void {
    this.links = links;
    this.drawLines();
  }

  setSelected(tile: TileCoordinate | null): void {
    this.selected = tile;
    this.drawLines();
  }

  setShowAll(showAll: boolean): void {
    this.showAll = showAll;
    this.drawLines();
  }

  setLinking(linking: Linking | null): void {
    const changed = this.linking !== linking;
    this.linking = linking;
    if (!changed) return;
    this.hovered = null;
    this.drawMarks();
  }

  setHovered(tile: TileCoordinate | null): void {
    this.hovered = tile;
    if (this.linking) this.drawMarks();
  }

  /** Call after zooming, too. */
  redraw(): void {
    this.drawLines();
    this.drawMarks();
  }

  private drawLines(): void {
    this.lines.clear();
    if (detailAt(this.scene.cameras.main.zoom) === 'far') return;
    for (const link of this.links) {
      // A delivery belongs to where it starts, and a supply to where it ends.
      const chosen =
        link.kind !== 'schedule' &&
        !link.automatic &&
        same(this.selected, link.kind === 'deliver' ? link.from : link.to);
      if (chosen) this.drawLink(link, 3, this.showAll ? 0.9 : 0.55);
      else if (this.showAll)
        this.drawLink(link, link.automatic ? 1.5 : 2.5, link.automatic ? 0.35 : 0.6);
    }
  }

  private drawLink(link: MapLink, width: number, alpha: number): void {
    const g = this.lines;
    // As thick at every zoom, but from close by they grow with the buildings.
    const zoom = Math.min(1.2, this.scene.cameras.main.zoom);
    const from = this.centreOf(link.from);
    const to = this.centreOf(link.to);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length === 0) return;
    const u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    const side = { x: -u.y, y: u.x };
    const at = (along: number, aside: number) =>
      [
        from.x + u.x * along + side.x * (ASIDE + aside),
        from.y + u.y * along + side.y * (ASIDE + aside),
      ] as const;
    const colour = COLOURS[link.kind];
    // A dark edge, or a green line is lost on grass.
    g.lineStyle((width + 2) / zoom, EDGE, alpha * 0.6).lineBetween(...at(0, 0), ...at(length, 0));
    g.lineStyle(width / zoom, colour, alpha).lineBetween(...at(0, 0), ...at(length, 0));
    // An arrow in the middle says which way.
    const size = Math.min((3 + width * 2) / zoom, length / 3);
    const tip = length / 2 + size;
    g.fillStyle(colour, Math.min(1, alpha + 0.25));
    g.fillTriangle(...at(tip, 0), ...at(tip - 2 * size, size), ...at(tip - 2 * size, -size));
  }

  private drawMarks(): void {
    const g = this.marks.clear();
    const { linking } = this;
    if (!linking) return;
    const { zoom } = this.scene.cameras.main;
    const t = this.tileSize;
    const colour = COLOURS[linking.link];
    const from = this.centreOf(linking.from);
    g.lineStyle(1.5 / zoom, RANGE, 0.8).strokeCircle(from.x, from.y, linking.range * t);
    for (const { x, y } of linking.stores) {
      g.fillStyle(colour, 0.25).fillRect(x * t, y * t, t, t);
      g.lineStyle(3 / zoom, colour, 1).strokeRect(x * t, y * t, t, t);
    }
    const aim = this.hovered;
    if (!aim || same(aim, linking.from)) return;
    const possible = linking.stores.some((s) => same(aim, s));
    drawAim(g, zoom, from, this.centreOf(aim), possible ? colour : IMPOSSIBLE);
  }

  private centreOf(tile: TileCoordinate) {
    return { x: (tile.x + 0.5) * this.tileSize, y: (tile.y + 0.5) * this.tileSize };
  }
}
