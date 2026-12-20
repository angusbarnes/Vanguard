import * as Phaser from 'phaser';
import { TERRAIN_DEFINITIONS, type TerrainId } from '@vanguard/shared';
import { TERRAIN_COLOURS } from '../rendering/terrainPalette';

const PREVIEW_SIZE = 16;
const TILE_PX = 24;

/**
 * Placeholder scene for milestone 1. It proves the Phaser pipeline and the
 * shared definitions reach the client by drawing a decorative terrain patch
 * and a legend built from TERRAIN_DEFINITIONS.
 *
 * This is NOT the world map: the patch is generated locally for decoration.
 * The authoritative map, panning, zooming and tile selection arrive in
 * milestone 2 via the world snapshot API.
 */
export class WorldPreviewScene extends Phaser.Scene {
  private patch?: Phaser.GameObjects.Graphics;
  private legend?: Phaser.GameObjects.Container;
  private caption?: Phaser.GameObjects.Text;

  constructor() {
    super('world-preview');
  }

  create(): void {
    this.patch = this.add.graphics();
    this.drawPatch(this.patch);
    this.legend = this.buildLegend();
    this.caption = this.add
      .text(0, 0, 'Terrain preview. The shared world map arrives in Milestone 2.', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        color: '#c9d1c4',
      })
      .setOrigin(0.5, 0);

    this.layout();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    });
  }

  private drawPatch(g: Phaser.GameObjects.Graphics): void {
    for (let y = 0; y < PREVIEW_SIZE; y++) {
      for (let x = 0; x < PREVIEW_SIZE; x++) {
        g.fillStyle(TERRAIN_COLOURS[decorativeTerrainAt(x, y)], 1);
        g.fillRect(x * TILE_PX, y * TILE_PX, TILE_PX - 1, TILE_PX - 1);
      }
    }
  }

  private buildLegend(): Phaser.GameObjects.Container {
    const items = TERRAIN_DEFINITIONS.map((terrain, i) => {
      const swatch = this.add
        .rectangle(0, i * 26, 16, 16, TERRAIN_COLOURS[terrain.id])
        .setOrigin(0, 0);
      const label = this.add.text(24, i * 26, terrain.name, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        color: '#e8ece4',
      });
      return [swatch, label];
    }).flat();
    return this.add.container(0, 0, items);
  }

  private layout(): void {
    const { width, height } = this.scale;
    const patchPx = PREVIEW_SIZE * TILE_PX;
    const legendWidth = 140;
    const totalWidth = patchPx + 32 + legendWidth;
    const left = Math.max(16, (width - totalWidth) / 2);
    const top = Math.max(16, (height - patchPx) / 2 - 12);

    this.patch?.setPosition(left, top);
    this.legend?.setPosition(left + patchPx + 32, top);
    this.caption?.setPosition(left + totalWidth / 2, top + patchPx + 16);
  }
}

/**
 * Deterministic decorative terrain layout (a few overlapping "blobs").
 * Purely cosmetic; it never leaves the client.
 */
function decorativeTerrainAt(x: number, y: number): TerrainId {
  const d = (cx: number, cy: number) => Math.hypot(x - cx, y - cy);
  if (d(12, 3) < 3.2) return 'water';
  if (d(3, 12) < 2.2) return 'mountains';
  if (d(4, 11) < 4) return 'hills';
  if (d(11, 11) < 3.6) return 'forest';
  if (x + y > 25) return 'desert';
  return 'grassland';
}
