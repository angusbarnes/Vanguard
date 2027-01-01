import * as Phaser from 'phaser';
import { greyscale, TINTED_SHEETS } from '../assets/greyscale';
import {
  ASSET_BASE,
  assetManifestSchema,
  MANIFEST_KEY,
  TEXTURES,
  type AssetManifest,
} from '../assets/manifest';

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

    for (const sheet of [
      'terrain',
      'resources',
      'items',
      'units',
      'buildings',
      'armies',
      'convoys',
      'builders',
      'battles',
    ] as const) {
      const { image, frameWidth, frameHeight } = manifest[sheet];
      this.load.spritesheet(TEXTURES[sheet], image, { frameWidth, frameHeight });
    }
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      this.removeColours(manifest);
      this.scene.start('world');
    });
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) =>
      this.showError(`Could not load ${file.src}`),
    );
    this.load.start();
  }

  /** The armies, convoys and builders get the colour of their owner instead. */
  private removeColours(manifest: AssetManifest): void {
    for (const sheet of TINTED_SHEETS) {
      const key = TEXTURES[sheet];
      const image = this.textures.get(key).getSourceImage();
      if (!(image instanceof HTMLImageElement)) continue;
      this.textures.remove(key);
      const grey = this.textures.addCanvas(key, greyscale(image));
      const { frameWidth, frameHeight } = manifest[sheet];
      if (grey) this.textures.addSpriteSheet(key, grey, { frameWidth, frameHeight });
    }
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
