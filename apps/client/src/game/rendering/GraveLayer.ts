import type * as Phaser from 'phaser';
import type { MapPoint } from '@vanguard/game-engine';
import { BATTLE_FRAMES, TEXTURES, type AssetManifest } from '../assets/manifest';
import type { MapGrave } from '../bridge';

const SPRITE = 32;
const MIN_SCREEN_PIXELS = 18;

/** Draws a gravestone where each battle took place, until the player clears it. */
export class GraveLayer {
  private readonly container: Phaser.GameObjects.Container;
  private readonly ring: Phaser.GameObjects.Graphics;
  private graves: readonly MapGrave[] = [];
  private selectedId: string | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly manifest: AssetManifest,
    depth: number,
  ) {
    this.ring = scene.add.graphics().setDepth(depth);
    this.container = scene.add.container(0, 0).setDepth(depth);
  }

  setGraves(graves: readonly MapGrave[]): void {
    this.graves = graves;
    this.redraw();
  }

  select(id: string | null): void {
    if (id === this.selectedId) return;
    this.selectedId = id;
    this.redraw();
  }

  /** Call after zooming, too. */
  redraw(): void {
    this.container.removeAll(true);
    this.ring.clear();
    const t = this.manifest.tileSize;
    const scale = this.scale();
    const frame = this.manifest.battles.frames[BATTLE_FRAMES.grave];
    for (const { id, location } of this.graves) {
      const x = location.x * t;
      const y = location.y * t;
      if (frame !== undefined) {
        this.container.add(this.scene.add.image(x, y, TEXTURES.battles, frame).setScale(scale));
      }
      if (id === this.selectedId) {
        this.ring.lineStyle(2 * scale, 0xffffff, 0.95).strokeCircle(x, y, SPRITE * scale * 0.56);
      }
    }
  }

  /** Graves under a world position (pixels), the closest first. */
  at(world: MapPoint): MapGrave[] {
    const t = this.manifest.tileSize;
    const reach = (SPRITE * this.scale()) / 2;
    return this.graves
      .map((grave) => ({
        grave,
        distance: Math.hypot(world.x - grave.location.x * t, world.y - grave.location.y * t),
      }))
      .filter((g) => g.distance <= reach)
      .sort((a, b) => a.distance - b.distance || (a.grave.id < b.grave.id ? -1 : 1))
      .map((g) => g.grave);
  }

  private scale(): number {
    return Math.max(0.8, MIN_SCREEN_PIXELS / SPRITE / this.scene.cameras.main.zoom);
  }
}
