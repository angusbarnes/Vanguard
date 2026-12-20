import * as Phaser from 'phaser';
import { ASSET_BASE, assetManifestSchema, MANIFEST_KEY, TEXTURES } from '../assets/manifest';

/**
 * Loads the asset manifest, then every spritesheet it lists, then starts the
 * world scene. Asset problems are reported on screen rather than failing silently.
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  preload(): void {
    this.load.setBaseURL(ASSET_BASE);
    this.load.json(MANIFEST_KEY, 'manifest.json');
  }

  create(): void {
    const parsed = assetManifestSchema.safeParse(this.cache.json.get(MANIFEST_KEY));
    if (!parsed.success) {
      this.showError(
        `Invalid asset manifest: ${parsed.error.issues[0]?.message ?? 'unknown error'}`,
      );
      return;
    }
    const manifest = parsed.data;
    this.registry.set(MANIFEST_KEY, manifest);

    this.load.spritesheet(TEXTURES.terrain, manifest.terrain.image, {
      frameWidth: manifest.terrain.frameWidth,
      frameHeight: manifest.terrain.frameHeight,
    });
    this.load.spritesheet(TEXTURES.resources, manifest.resources.image, {
      frameWidth: manifest.resources.frameWidth,
      frameHeight: manifest.resources.frameHeight,
    });
    this.load.once(Phaser.Loader.Events.COMPLETE, () => this.scene.start('world'));
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) =>
      this.showError(`Could not load ${file.src}`),
    );
    this.load.start();
  }

  private showError(message: string): void {
    this.add
      .text(this.scale.width / 2, this.scale.height / 2, message, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        color: '#e07a6a',
      })
      .setOrigin(0.5);
  }
}
