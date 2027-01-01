import type * as Phaser from 'phaser';
import type { TileBounds } from '@vanguard/shared';
import { TEXTURES, type AssetManifest } from '../assets/manifest';
import type { MapBuilding } from '../bridge';

const DISC = 'product-disc';
const DISC_PIXELS = 48;
const INK = 0x10151b;

/** In which sheets the picture of something made can be. */
const SHEETS = ['resources', 'items', 'units'] as const;

interface Sign {
  /** What it was made for. */
  key: string;
  x: number;
  y: number;
  parts: readonly Phaser.GameObjects.Image[];
}

/**
 * What each of the player's buildings is making, over the middle of it. Only
 * in the detail view: there are no pictures at all until it is used, they are
 * made again only when a building makes something else, and those out of view
 * are not drawn. All are plain images, so the graphics card gets them in a few
 * batches.
 */
export class ProductLayer {
  private readonly signs = new Map<string, Sign>();
  private readonly discs: Phaser.GameObjects.Container;
  private readonly icons: Phaser.GameObjects.Container;
  private buildings: readonly MapBuilding[] = [];
  private area: TileBounds | null = null;
  private shown = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly manifest: AssetManifest,
    depth: number,
  ) {
    // Apart, so that the discs are one batch and the icons the next.
    this.discs = scene.add.container(0, 0).setDepth(depth).setVisible(false);
    this.icons = scene.add.container(0, 0).setDepth(depth).setVisible(false);
  }

  setBuildings(buildings: readonly MapBuilding[]): void {
    this.buildings = buildings;
    if (this.shown) this.update();
  }

  setArea(area: TileBounds | null): void {
    this.area = area;
    if (this.shown) this.cull();
  }

  setVisible(shown: boolean): void {
    if (shown === this.shown) return;
    this.shown = shown;
    this.discs.setVisible(shown);
    this.icons.setVisible(shown);
    if (shown) this.update();
  }

  private update(): void {
    const present = new Set<string>();
    for (const b of this.buildings) {
      if (b.makes === null) continue;
      present.add(b.id);
      const key = `${b.makes}/${b.x},${b.y}`;
      const before = this.signs.get(b.id);
      if (before?.key === key) continue;
      before?.parts.forEach((p) => p.destroy());
      this.signs.set(b.id, { key, x: b.x, y: b.y, parts: this.draw(b, b.makes) });
    }
    for (const [id, sign] of this.signs) {
      if (present.has(id)) continue;
      sign.parts.forEach((p) => p.destroy());
      this.signs.delete(id);
    }
    this.cull();
  }

  private cull(): void {
    const { area } = this;
    for (const { x, y, parts } of this.signs.values()) {
      const visible =
        !!area && x >= area.x && y >= area.y && x < area.x + area.width && y < area.y + area.height;
      for (const part of parts) part.setVisible(visible);
    }
  }

  private draw(b: MapBuilding, assetId: string): Phaser.GameObjects.Image[] {
    const sheet = SHEETS.find((s) => this.manifest[s].frames[assetId] !== undefined);
    if (!sheet) return []; // No art yet.
    const t = this.manifest.tileSize;
    const x = (b.x + 0.5) * t;
    const y = (b.y + 0.5) * t;
    this.makeDisc();
    const disc = this.scene.add.image(x, y, DISC).setDisplaySize(t * 0.72, t * 0.72);
    const { frames, frameWidth, frameHeight } = this.manifest[sheet];
    const icon = this.scene.add.image(x, y, TEXTURES[sheet], frames[assetId]);
    icon.setScale(t / 2 / Math.max(frameWidth, frameHeight));
    this.discs.add(disc);
    this.icons.add(icon);
    return [disc, icon];
  }

  /** The dark ground that makes an icon stand out from any building. */
  private makeDisc(): void {
    if (this.scene.textures.exists(DISC)) return;
    const r = DISC_PIXELS / 2;
    const g = this.scene.make.graphics({}, false);
    g.fillStyle(0xf2d58a, 0.9).fillCircle(r, r, r);
    g.fillStyle(INK, 1).fillCircle(r, r, r - 3);
    g.generateTexture(DISC, DISC_PIXELS, DISC_PIXELS);
    g.destroy();
  }
}
