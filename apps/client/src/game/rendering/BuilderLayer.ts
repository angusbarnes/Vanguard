import type * as Phaser from 'phaser';
import { builderFrame, TEXTURES, type AssetManifest } from '../assets/manifest';
import type { MapBuilding } from '../bridge';
import { BuilderCrew } from '../builders';

/** Below this zoom builders would be specks. */
const MIN_ZOOM = 0.5;
const STEPS_PER_TILE = 5;
const HAMMER_MS = 350;

/** Draws the builders. Nobody can click on them. */
export class BuilderLayer {
  private readonly crew = new BuilderCrew();
  private readonly container: Phaser.GameObjects.Container;
  private readonly sprites = new Map<number, Phaser.GameObjects.Image>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly manifest: AssetManifest,
    depth: number,
  ) {
    this.container = scene.add.container(0, 0).setDepth(depth);
  }

  setBuildings(buildings: readonly MapBuilding[]): void {
    this.crew.setBuildings(buildings);
  }

  /** Puts everyone where they are at `now` (game time, ms). */
  draw(now: number, paused: boolean): void {
    const builders = this.crew.update(now);
    this.container.setVisible(this.scene.cameras.main.zoom >= MIN_ZOOM);
    const present = new Set(builders.map((b) => b.id));
    for (const [id, sprite] of this.sprites) {
      if (present.has(id)) continue;
      sprite.destroy();
      this.sprites.delete(id);
    }
    const t = this.manifest.tileSize;
    const hammering = !paused && Math.floor(this.scene.time.now / HAMMER_MS) % 2 === 1;
    for (const { id, colour, position, walkingTo } of builders) {
      let sprite = this.sprites.get(id);
      if (!sprite) {
        sprite = this.scene.add.image(0, 0, TEXTURES.builders).setOrigin(0.5, 1).setTint(colour);
        this.container.add(sprite);
        this.sprites.set(id, sprite);
      }
      sprite.setPosition(position.x * t, position.y * t);
      const stepping =
        Math.floor((position.x + position.y) * STEPS_PER_TILE) % 2 === 0 ? 'walk' : 'stand';
      const pose = walkingTo ? stepping : hammering ? 'work' : 'stand';
      const frame = this.manifest.builders.frames[builderFrame(pose)];
      if (frame !== undefined) sprite.setFrame(frame);
      // They face where they go, and the middle of the tile while they work.
      sprite.setFlipX(walkingTo ? walkingTo.x < position.x : position.x % 1 > 0.5);
    }
  }
}
