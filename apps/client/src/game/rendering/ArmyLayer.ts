import type * as Phaser from 'phaser';
import { isMoving, positionAt, type MapPoint } from '@vanguard/game-engine';
import { armyFrame, TEXTURES, type AssetManifest } from '../assets/manifest';
import type { MapArmy } from '../bridge';

const SPRITE = 32;
/** The front row stands on the army's position. */
const ORIGIN = { x: 0.5, y: 0.92 };
const MIN_SCREEN_PIXELS = 26;
/** An order being given: what it would do to whoever is there. */
const FRIENDLY = 0xffffff;
const HOSTILE = 0xff6b57;

/** Larger armies are drawn larger, but only slowly (spec 17.3): the picture tells the size. */
const scaleFor = (size: number) => Math.min(1.5, 0.8 + 0.07 * Math.log(1 + size));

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
      let sprite = this.sprites.get(army.id);
      if (!sprite) {
        sprite = this.scene.add.image(0, 0, TEXTURES.armies).setOrigin(ORIGIN.x, ORIGIN.y);
        this.container.add(sprite);
        this.sprites.set(army.id, sprite);
      }
      // A tier without art of its own is drawn with the first picture, rather than not at all.
      sprite.setFrame(this.manifest.armies.frames[armyFrame(army.size)] ?? 0).setTint(army.colour);
    }
  }

  /** Puts everything where it is at `now`. `aim` is a destination being chosen. */
  draw(
    now: number,
    selectedId: string | null,
    aim: (MapPoint & { hostile: boolean }) | null,
  ): void {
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

      if (isMoving(army.leg, now) && (army.own || selected)) {
        this.drawRoute(x, y, army.leg.destination, army.colour, selected ? 0.95 : 0.45);
      }
      if (selected) {
        const r = Math.max(9, 8 / zoom);
        g.lineStyle(2 / zoom, 0xffffff, 0.95).strokeEllipse(x, y, r * 2, r * 1.1);
        if (aim) this.drawAim(x, y, aim, aim.hostile ? HOSTILE : FRIENDLY);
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

  /** A dashed line to a target, with a reticle that a finger does not cover. */
  private drawAim(x: number, y: number, to: MapPoint, colour: number): void {
    const zoom = this.scene.cameras.main.zoom;
    const t = this.manifest.tileSize;
    const g = this.lines;
    const end = { x: to.x * t, y: to.y * t };
    const length = Math.hypot(end.x - x, end.y - y);
    const dash = 9 / zoom;
    const at = (d: number) => {
      const f = length === 0 ? 0 : Math.min(1, d / length);
      return [x + (end.x - x) * f, y + (end.y - y) * f] as const;
    };
    g.lineStyle(3 / zoom, colour, 0.95);
    for (let d = 0; d < length; d += dash * 2) g.lineBetween(...at(d), ...at(d + dash));
    const r = 13 / zoom;
    g.strokeCircle(end.x, end.y, r);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      g.lineBetween(
        end.x + dx * r * 0.6,
        end.y + dy * r * 0.6,
        end.x + dx * r * 1.6,
        end.y + dy * r * 1.6,
      );
    }
  }

  /** Armies whose picture is under a world position (pixels), the closest first. */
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
