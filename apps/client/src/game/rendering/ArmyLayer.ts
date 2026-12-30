import type * as Phaser from 'phaser';
import { isMoving, positionAt, type MapPoint } from '@vanguard/game-engine';
import { ARMY_FRAMES, TEXTURES, type AssetManifest } from '../assets/manifest';
import type { MapArmy } from '../bridge';

const SPRITE = 32;
/** The pole of the banner stands on the army's position. */
const ORIGIN = { x: 0.3, y: 0.92 };
const MIN_SCREEN_PIXELS = 18;
const OWN_COLOUR = 0xf0cf7a;
const RIVAL_COLOUR = 0xe8806c;

/** Larger armies get a larger banner, but only slowly (spec 17.3). */
const scaleFor = (size: number) => Math.min(1.5, 0.6 + 0.1 * Math.log(1 + size));

/** The marker of a battle stands for everyone fighting in it. */
const isShown = (army: MapArmy, now: number) => !army.inBattle || isMoving(army.leg, now);

/**
 * Draws armies. They move every frame, so each one keeps its sprite and only
 * the position changes.
 */
export class ArmyLayer {
  private readonly container: Phaser.GameObjects.Container;
  private readonly lines: Phaser.GameObjects.Graphics;
  private readonly sprites = new Map<string, Phaser.GameObjects.Image>();
  private armies: readonly MapArmy[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly manifest: AssetManifest,
    depth: number,
  ) {
    this.lines = scene.add.graphics().setDepth(depth);
    this.container = scene.add.container(0, 0).setDepth(depth + 1);
  }

  get(id: string | null): MapArmy | undefined {
    return this.armies.find((a) => a.id === id);
  }

  setArmies(armies: readonly MapArmy[]): void {
    this.armies = armies;
    const present = new Set(armies.map((a) => a.id));
    for (const [id, sprite] of this.sprites) {
      if (present.has(id)) continue;
      sprite.destroy();
      this.sprites.delete(id);
    }
    for (const army of armies) {
      if (this.sprites.has(army.id)) continue;
      const frame = this.manifest.armies.frames[army.own ? ARMY_FRAMES.own : ARMY_FRAMES.rival];
      if (frame === undefined) continue;
      const sprite = this.scene.add
        .image(0, 0, TEXTURES.armies, frame)
        .setOrigin(ORIGIN.x, ORIGIN.y);
      this.container.add(sprite);
      this.sprites.set(army.id, sprite);
    }
  }

  /** Puts everything where it is at `now`. `aim` is a destination being chosen. */
  draw(now: number, selectedId: string | null, aim: MapPoint | null): void {
    const zoom = this.scene.cameras.main.zoom;
    const t = this.manifest.tileSize;
    const g = this.lines.clear();
    for (const army of this.armies) {
      const position = positionAt(army.leg, now);
      const selected = army.id === selectedId;
      const x = position.x * t;
      const y = position.y * t;
      this.sprites
        .get(army.id)
        ?.setPosition(x, y)
        .setScale(this.scaleOf(army, zoom))
        .setVisible(isShown(army, now));

      const colour = army.own ? OWN_COLOUR : RIVAL_COLOUR;
      if (isMoving(army.leg, now) && (army.own || selected)) {
        this.drawRoute(x, y, army.leg.destination, colour, selected ? 0.95 : 0.45);
      }
      if (selected) {
        const r = Math.max(9, 8 / zoom);
        g.lineStyle(2 / zoom, 0xffffff, 0.95).strokeEllipse(x, y, r * 2, r * 1.1);
        if (aim) this.drawRoute(x, y, aim, 0xffffff, 0.9);
      }
    }
  }

  private drawRoute(x: number, y: number, to: MapPoint, colour: number, alpha: number): void {
    const zoom = this.scene.cameras.main.zoom;
    const t = this.manifest.tileSize;
    this.lines.lineStyle(2 / zoom, colour, alpha);
    this.lines.lineBetween(x, y, to.x * t, to.y * t);
    this.lines.strokeCircle(to.x * t, to.y * t, 5 / zoom);
  }

  /** Armies whose banner is under a world position (pixels), the closest first. */
  at(world: MapPoint, now: number): MapArmy[] {
    const zoom = this.scene.cameras.main.zoom;
    const t = this.manifest.tileSize;
    return this.armies
      .filter((army) => isShown(army, now))
      .map((army) => {
        const position = positionAt(army.leg, now);
        const size = SPRITE * this.scaleOf(army, zoom);
        const left = position.x * t - size * ORIGIN.x;
        const top = position.y * t - size * ORIGIN.y;
        const hit =
          world.x >= left && world.x <= left + size && world.y >= top && world.y <= top + size;
        const distance = Math.hypot(world.x - left - size / 2, world.y - top - size / 2);
        return { army, hit, distance };
      })
      .filter((c) => c.hit)
      .sort((a, b) => a.distance - b.distance || (a.army.id < b.army.id ? -1 : 1))
      .map((c) => c.army);
  }

  private scaleOf(army: MapArmy, zoom: number): number {
    return Math.max(scaleFor(army.size), MIN_SCREEN_PIXELS / SPRITE / zoom);
  }
}
