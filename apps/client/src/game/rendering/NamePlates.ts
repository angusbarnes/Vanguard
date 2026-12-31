import type * as Phaser from 'phaser';
import type { MapBuilding } from '../bridge';
import { cssColour } from '../colours';

/** Distance between the plate and the building, in screen pixels. */
const GAP = 6;

/**
 * Name plates above named capitals, in the colour of the owner. They keep the same size on screen at every
 * zoom level, so they are drawn at the inverse scale of the camera.
 */
export class NamePlates {
  private readonly container: Phaser.GameObjects.Container;
  private plates: Phaser.GameObjects.Text[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly tileSize: number,
    depth: number,
  ) {
    this.container = scene.add.container(0, 0).setDepth(depth);
  }

  setBuildings(buildings: readonly MapBuilding[]): void {
    this.container.removeAll(true);
    this.plates = buildings
      .filter((b) => b.name !== null)
      .map((b) => {
        const plate = this.scene.add
          .text((b.x + 0.5) * this.tileSize, 0, b.name ?? '', {
            fontFamily: 'system-ui, "Segoe UI", sans-serif',
            fontSize: '13px',
            fontStyle: 'bold',
            color: cssColour(b.colour),
            backgroundColor: 'rgba(18, 25, 20, 0.88)',
            padding: { x: 7, y: 3 },
          })
          .setOrigin(0.5, 1)
          .setData('top', b.y * this.tileSize);
        // Text is a picture: draw it as finely as the screen can show it.
        plate.setResolution(window.devicePixelRatio);
        return plate;
      });
    this.container.add(this.plates);
    this.onZoomChanged();
  }

  onZoomChanged(): void {
    const scale = 1 / this.scene.cameras.main.zoom;
    for (const plate of this.plates) {
      plate.setScale(scale).setY((plate.getData('top') as number) - GAP * scale);
    }
  }
}
