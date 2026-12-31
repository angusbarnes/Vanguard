import type * as Phaser from 'phaser';
import { isMoving, positionAt, type MapPoint } from '@vanguard/game-engine';
import { CONVOY_FRAME, TEXTURES, type AssetManifest } from '../assets/manifest';
import type { MapConvoy } from '../bridge';

const SPRITE = 32;
/** The wheels stand on the convoy's position. */
const ORIGIN = { x: 0.5, y: 0.88 };
const SCALE = 0.8;
const MIN_SCREEN_PIXELS = 20;

/** Draws convoys on their way, and the road ahead of the player's own. */
export class ConvoyLayer {
  private readonly container: Phaser.GameObjects.Container;
  private readonly lines: Phaser.GameObjects.Graphics;
  private readonly sprites = new Map<string, Phaser.GameObjects.Image>();
  private convoys: readonly MapConvoy[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly manifest: AssetManifest,
    depth: number,
  ) {
    this.lines = scene.add.graphics().setDepth(depth);
    this.container = scene.add.container(0, 0).setDepth(depth + 1);
  }

  get(id: string | null): MapConvoy | undefined {
    return this.convoys.find((c) => c.id === id);
  }

  setConvoys(convoys: readonly MapConvoy[]): void {
    this.convoys = convoys;
    const present = new Set(convoys.map((c) => c.id));
    for (const [id, sprite] of this.sprites) {
      if (present.has(id)) continue;
      sprite.destroy();
      this.sprites.delete(id);
    }
    for (const convoy of convoys) {
      let sprite = this.sprites.get(convoy.id);
      if (!sprite) {
        sprite = this.scene.add
          .image(0, 0, TEXTURES.convoys, this.manifest.convoys.frames[CONVOY_FRAME] ?? 0)
          .setOrigin(ORIGIN.x, ORIGIN.y);
        this.container.add(sprite);
        this.sprites.set(convoy.id, sprite);
      }
      // It is drawn facing right.
      const { start, destination } = convoy.leg;
      sprite.setTint(convoy.colour).setFlipX(destination.x < start.x);
    }
  }

  /** Puts everything where it is at `now` (game time, ms). */
  draw(now: number, selectedId: string | null): void {
    const zoom = this.scene.cameras.main.zoom;
    const t = this.manifest.tileSize;
    const g = this.lines.clear();
    for (const { id, own, colour, leg } of this.convoys) {
      const position = positionAt(leg, now);
      const x = position.x * t;
      const y = position.y * t;
      this.sprites.get(id)?.setPosition(x, y).setScale(this.scale());
      const selected = id === selectedId;
      if (isMoving(leg, now) && (own || selected)) {
        const to = { x: leg.destination.x * t, y: leg.destination.y * t };
        g.lineStyle(1.5 / zoom, colour, selected ? 0.9 : 0.35).lineBetween(x, y, to.x, to.y);
      }
      if (selected) {
        const r = Math.max(11, 9 / zoom);
        g.lineStyle(2 / zoom, 0xffffff, 0.95).strokeEllipse(x, y, r * 2, r * 1.1);
      }
    }
  }

  /** Convoys whose picture is under a world position (pixels), the closest first. */
  at(world: MapPoint, now: number): MapConvoy[] {
    const t = this.manifest.tileSize;
    const size = SPRITE * this.scale();
    return this.convoys
      .map((convoy) => {
        const position = positionAt(convoy.leg, now);
        const dx = world.x - position.x * t;
        const dy = world.y - (position.y * t - size * (ORIGIN.y - 0.5));
        return { convoy, distance: Math.max(Math.abs(dx), Math.abs(dy)) };
      })
      .filter((c) => c.distance <= size / 2)
      .sort((a, b) => a.distance - b.distance || (a.convoy.id < b.convoy.id ? -1 : 1))
      .map((c) => c.convoy);
  }

  private scale(): number {
    return Math.max(SCALE, MIN_SCREEN_PIXELS / SPRITE / this.scene.cameras.main.zoom);
  }
}
