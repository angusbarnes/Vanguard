import type * as Phaser from 'phaser';
import type { TileBounds } from '@vanguard/shared';
import { TEXTURES, type AssetManifest } from '../assets/manifest';
import type { Chunk, WorldMapData } from '../map/WorldMapData';
import { overlaps } from '../map/area';

const OVERVIEW_KEY = 'world-overview';
const WHITE = 0xffffff;

interface Drawn {
  map: Phaser.Tilemaps.Tilemap;
  layer: Phaser.Tilemaps.TilemapLayer | Phaser.Tilemaps.TilemapGPULayer | null;
  /** Made when the icons are first shown. */
  icons: Phaser.GameObjects.Container | null;
  /** The deposits the icons were last filtered by. */
  filter: string;
}

/** Which deposits to show: all of them, only some, or none. */
export type DepositFilter = 'all' | 'none' | readonly string[];

/**
 * The ground: a small picture of the whole world, and over it the chunks that
 * are known and in view, with the icons of their deposits. Where a chunk has not
 * arrived yet, the picture shows through.
 */
export class TerrainLayer {
  private readonly drawn = new Map<Chunk, Drawn>();
  private area: TileBounds | null = null;
  private deposits: DepositFilter = 'none';

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly manifest: AssetManifest,
    private readonly world: WorldMapData,
    private readonly depth: { terrain: number; deposits: number },
  ) {
    this.drawOverview();
  }

  /** What is in view, in tiles; null if it is too far away for tiles. */
  setArea(area: TileBounds | null): void {
    this.area = area;
    this.update();
  }

  setDeposits(filter: DepositFilter): void {
    this.deposits = filter;
    this.update();
  }

  /** Call also when chunks have arrived or are gone. */
  update(): void {
    const known = new Set(this.world.loadedChunks());
    for (const [chunk, { map, icons }] of this.drawn) {
      if (known.has(chunk)) continue;
      map.destroy();
      icons?.destroy();
      this.drawn.delete(chunk);
    }
    for (const chunk of known) {
      const visible = !!this.area && overlaps(chunk.bounds, this.area);
      let drawn = this.drawn.get(chunk);
      if (!visible) {
        drawn?.layer?.setVisible(false);
        drawn?.icons?.setVisible(false);
        continue;
      }
      if (!drawn) {
        drawn = this.draw(chunk);
        this.drawn.set(chunk, drawn);
      }
      drawn.layer?.setVisible(true);
      this.showIcons(chunk, drawn);
    }
  }

  private draw({ bounds, terrain }: Chunk): Drawn {
    const t = this.manifest.tileSize;
    const rows: number[][] = [];
    for (let i = 0; i < terrain.length; i += bounds.width) {
      // Unknown terrain (no frame in the manifest) renders as an empty tile.
      rows.push(
        terrain.slice(i, i + bounds.width).map((id) => this.manifest.terrain.frames[id] ?? -1),
      );
    }
    const map = this.scene.make.tilemap({ data: rows, tileWidth: t, tileHeight: t });
    const tileset = map.addTilesetImage(TEXTURES.terrain, TEXTURES.terrain, t, t);
    if (!tileset) throw new Error('Could not create terrain tileset');
    const layer = map.createLayer(0, tileset, bounds.x * t, bounds.y * t);
    layer?.setDepth(this.depth.terrain);
    return { map, layer, icons: null, filter: '' };
  }

  private showIcons(chunk: Chunk, drawn: Drawn): void {
    const { deposits } = this;
    if (deposits === 'none') {
      drawn.icons?.setVisible(false);
      return;
    }
    drawn.icons ??= this.drawIcons(chunk);
    drawn.icons.setVisible(true);
    const filter = deposits === 'all' ? '' : deposits.join();
    if (filter === drawn.filter) return;
    drawn.filter = filter;
    drawn.icons.iterate((icon: Phaser.GameObjects.Image) =>
      icon.setVisible(deposits === 'all' || deposits.includes(icon.getData('resource') as string)),
    );
  }

  /** One icon per deposit; tiles with several deposits show them in quadrants. */
  private drawIcons({ deposits }: Chunk): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0).setDepth(this.depth.deposits);
    const t = this.manifest.tileSize;
    for (const [tile, here] of deposits) {
      const x = (tile % this.world.width) * t;
      const y = Math.floor(tile / this.world.width) * t;
      here.forEach(({ resourceId }, i) => {
        const frame = this.manifest.resources.frames[resourceId];
        if (frame === undefined) return;
        const single = here.length === 1;
        const ox = single ? t / 2 : t / 4 + (i % 2) * (t / 2);
        const oy = single ? t / 2 : t / 4 + Math.floor(i / 2) * (t / 2);
        const icon = this.scene.add.image(x + ox, y + oy, TEXTURES.resources, frame);
        icon.setData('resource', resourceId);
        if (!single) icon.setScale(0.8);
        container.add(icon);
      });
    }
    return container;
  }

  /** One pixel per sample, in the average colour of the tile that stands for the terrain. */
  private drawOverview(): void {
    const { step, width, height, terrainPalette, terrain } = this.world.overview;
    const colours = terrainPalette.map((id) => this.averageColour(id));
    this.scene.textures.remove(OVERVIEW_KEY);
    const texture = this.scene.textures.createCanvas(OVERVIEW_KEY, width, height);
    if (!texture) throw new Error('Could not create the overview of the world');
    const pixels = texture.context.createImageData(width, height);
    for (let i = 0; i < terrain.length; i++) {
      const colour = colours[parseInt(terrain[i]!, 36)] ?? WHITE;
      pixels.data.set([colour >> 16, (colour >> 8) & 255, colour & 255, 255], i * 4);
    }
    texture.context.putImageData(pixels, 0, 0);
    texture.refresh();
    // At the right and bottom edge a sample may stand for fewer tiles than the others.
    const t = this.manifest.tileSize;
    this.scene.add
      .image(0, 0, OVERVIEW_KEY)
      .setOrigin(0, 0)
      .setScale(step * t)
      .setCrop(0, 0, this.world.width / step, this.world.height / step)
      .setDepth(this.depth.terrain - 1);
  }

  private averageColour(terrainId: string): number {
    const { frames, frameWidth, frameHeight } = this.manifest.terrain;
    const index = frames[terrainId];
    if (index === undefined) return 0;
    const frame = this.scene.textures.getFrame(TEXTURES.terrain, index);
    const canvas = document.createElement('canvas');
    canvas.width = frameWidth;
    canvas.height = frameHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!frame || !context) return 0;
    context.drawImage(
      frame.source.image as CanvasImageSource,
      frame.cutX,
      frame.cutY,
      frameWidth,
      frameHeight,
      0,
      0,
      frameWidth,
      frameHeight,
    );
    const { data } = context.getImageData(0, 0, frameWidth, frameHeight);
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i++) if (i % 4 < 3) sum[i % 4]! += data[i]!;
    const [r, g, b] = sum.map((s) => Math.round(s / (data.length / 4)));
    return (r! << 16) | (g! << 8) | b!;
  }
}
