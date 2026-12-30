import type * as Phaser from 'phaser';
import type { MapPoint } from '@vanguard/game-engine';
import { BATTLE_FRAMES, TEXTURES, type AssetManifest } from '../assets/manifest';
import type { MapBattle } from '../bridge';

const SPRITE = 32;
const MIN_SCREEN_PIXELS = 26;
const BAR_HEIGHT = 5;

/**
 * Draws battles in progress: one marker for all armies fighting in it, with a
 * bar that compares the two forces. It never gets smaller than
 * MIN_SCREEN_PIXELS, so that battles stand out on the zoomed-out map.
 */
export class BattleLayer {
  private readonly container: Phaser.GameObjects.Container;
  private readonly bars: Phaser.GameObjects.Graphics;
  private battles: readonly MapBattle[] = [];
  private selectedId: string | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly manifest: AssetManifest,
    depth: number,
  ) {
    this.container = scene.add.container(0, 0).setDepth(depth);
    this.bars = scene.add.graphics().setDepth(depth + 1);
  }

  get(id: string | null): MapBattle | undefined {
    return this.battles.find((b) => b.id === id);
  }

  setBattles(battles: readonly MapBattle[]): void {
    this.battles = battles;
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
    const g = this.bars.clear();
    const t = this.manifest.tileSize;
    const scale = this.scale();
    const size = SPRITE * scale;
    for (const battle of this.battles) {
      const x = battle.location.x * t;
      const y = battle.location.y * t;
      const frame = this.manifest.battles.frames[BATTLE_FRAMES.battle];
      if (frame !== undefined) {
        this.container.add(this.scene.add.image(x, y, TEXTURES.battles, frame).setScale(scale));
      }
      if (battle.id === this.selectedId) {
        g.lineStyle(2 * scale, 0xffffff, 0.95).strokeCircle(x, y, size * 0.56);
      }
      const [one, two] = battle.forces;
      const left = x - size / 2;
      const top = y + size * 0.6;
      const height = BAR_HEIGHT * scale;
      const share = (one.size / Math.max(1, one.size + two.size)) * size;
      g.fillStyle(0x1b1a12, 1);
      g.fillRect(left - scale, top - scale, size + 2 * scale, height + 2 * scale);
      g.fillStyle(one.colour, 1).fillRect(left, top, share, height);
      g.fillStyle(two.colour, 1).fillRect(left + share, top, size - share, height);
    }
  }

  /** The battle whose marker is under a world position (pixels). */
  at(world: MapPoint): MapBattle | undefined {
    const t = this.manifest.tileSize;
    const reach = (SPRITE * this.scale()) / 2;
    return this.battles.find(
      ({ location }) => Math.hypot(world.x - location.x * t, world.y - location.y * t) <= reach,
    );
  }

  private scale(): number {
    return Math.max(1, MIN_SCREEN_PIXELS / SPRITE / this.scene.cameras.main.zoom);
  }
}
