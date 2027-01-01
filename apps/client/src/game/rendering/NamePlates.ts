import type * as Phaser from 'phaser';
import type { MapBuilding } from '../bridge';
import { cssColour } from '../colours';
import { NEAR_MIN_ZOOM, TILES_MIN_ZOOM } from '../lod';

/** Distance between the plate and the building, in screen pixels. */
const GAP = 6;

/**
 * Name plates above named buildings, in the colour of the owner. They keep the same size on screen at every
 * zoom level, so they are drawn at the inverse scale of the camera.
 */
export class NamePlates {
  private readonly container: Phaser.GameObjects.Container;
  private plates: Phaser.GameObjects.Text[] = [];
  /** What the plates were made from. Writing text is slow, and names rarely change. */
  private written = '';

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly tileSize: number,
    depth: number,
  ) {
    this.container = scene.add.container(0, 0).setDepth(depth);
  }

  setBuildings(buildings: readonly MapBuilding[]): void {
    const named = buildings.filter((b) => b.name !== null);
    const written = JSON.stringify(
      named.map((b) => [b.name, b.x, b.y, b.colour, b.radius !== null]),
    );
    if (written === this.written) return;
    this.written = written;
    this.container.removeAll(true);
    this.plates = named.map((b) => {
      const plate = this.scene.add
        .text((b.x + 0.5) * this.tileSize, 0, b.name ?? '', {
          fontFamily: 'system-ui, "Segoe UI", sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: cssColour(b.colour),
          backgroundColor: 'rgba(17, 23, 30, 0.88)',
          padding: { x: 7, y: 3 },
        })
        .setOrigin(0.5, 1)
        .setData('top', b.y * this.tileSize)
        .setData('capital', b.radius !== null);
      // Text is a picture: draw it as finely as the screen can show it.
      plate.setResolution(window.devicePixelRatio);
      return plate;
    });
    this.container.add(this.plates);
    this.onZoomChanged();
  }

  /** From far away the symbols of whole settlements have the names of capitals instead. */
  onZoomChanged(): void {
    const { zoom } = this.scene.cameras.main;
    this.container.setVisible(zoom >= TILES_MIN_ZOOM);
    const scale = 1 / zoom;
    for (const plate of this.plates) {
      plate.setVisible(zoom >= NEAR_MIN_ZOOM || (plate.getData('capital') as boolean));
      plate.setScale(scale).setY((plate.getData('top') as number) - GAP * scale);
    }
  }
}
