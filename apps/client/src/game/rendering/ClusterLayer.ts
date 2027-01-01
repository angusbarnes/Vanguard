import type * as Phaser from 'phaser';
import type { MapPoint } from '@vanguard/game-engine';
import type { MapBuilding } from '../bridge';
import { asCluster, clusterBuildings, type BuildingCluster, type Clustered } from '../clusters';
import { cssColour } from '../colours';

/** Buildings closer together than this on screen become one symbol. */
const MERGE_PIXELS = 40;
const INK = 0x1b1a12;
const DAMAGED = 0xe0523c;
const FONT = 'system-ui, "Segoe UI", sans-serif';

/** In screen pixels. Large cities are larger, but only slowly. */
const radiusOf = ({ count }: BuildingCluster) => Math.min(30, 9 + 2.5 * Math.log2(count));

/**
 * The far level of detail: every settlement as one circle in the colour of its
 * owner, with the number of its buildings. Symbols keep their size on screen.
 */
export class ClusterLayer {
  private readonly circles: Phaser.GameObjects.Graphics;
  private readonly texts: Phaser.GameObjects.Container;
  private own: readonly Clustered[] = [];
  private others: readonly Clustered[] = [];
  private clusters: readonly BuildingCluster[] = [];
  /** The reach the clusters were made with; null if they have to be made again. */
  private reach: number | null = null;
  private visible = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly tileSize: number,
    depth: number,
  ) {
    this.circles = scene.add.graphics().setDepth(depth);
    this.texts = scene.add.container(0, 0).setDepth(depth);
  }

  setBuildings(buildings: readonly MapBuilding[]): void {
    // Those of others are only known where the player has looked from nearby.
    this.own = buildings.filter((b) => b.own).map(asCluster);
    this.reach = null;
    this.redraw();
  }

  setSettlements(settlements: readonly Clustered[]): void {
    this.others = settlements;
    this.reach = null;
    this.redraw();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.circles.setVisible(visible);
    this.texts.setVisible(visible);
  }

  /** Call after zooming, too. */
  redraw(): void {
    if (!this.visible) return;
    const { zoom } = this.scene.cameras.main;
    const reach = Math.max(1, Math.round(MERGE_PIXELS / this.tileSize / zoom));
    if (reach !== this.reach) {
      this.reach = reach;
      this.clusters = clusterBuildings([...this.own, ...this.others], reach);
      this.writeTexts();
    }
    const g = this.circles.clear();
    const px = 1 / zoom;
    this.clusters.forEach((c) => {
      const { x, y } = this.centre(c);
      const r = radiusOf(c) * px;
      g.fillStyle(INK, 1).fillCircle(x, y, r + 2 * px);
      g.fillStyle(c.colour, 1).fillCircle(x, y, r);
      // A capital has a second ring.
      if (c.hasCapital) g.lineStyle(2 * px, INK, 0.75).strokeCircle(x, y, r - 3 * px);
      if (c.damaged) g.lineStyle(2 * px, DAMAGED, 1).strokeCircle(x, y, r + 4 * px);
    });
    this.texts.iterate((text: Phaser.GameObjects.Text) => {
      text.setScale(px).setY(text.getData('y') + (text.getData('offset') as number) * px);
    });
  }

  private writeTexts(): void {
    this.texts.removeAll(true);
    const write = (c: BuildingCluster, value: string, offset: number, style: object) => {
      const { x, y } = this.centre(c);
      const text = this.scene.add
        .text(x, y, value, { fontFamily: FONT, fontStyle: 'bold', ...style })
        .setData({ y, offset });
      this.texts.add(text.setResolution(window.devicePixelRatio));
      return text;
    };
    for (const c of this.clusters) {
      if (c.count > 1) {
        write(c, String(c.count), 0, { fontSize: '12px', color: cssColour(INK) }).setOrigin(0.5);
      }
      if (c.name) {
        write(c, c.name, -radiusOf(c) - 6, {
          fontSize: '13px',
          color: cssColour(c.colour),
          backgroundColor: 'rgba(17, 23, 30, 0.88)',
          padding: { x: 7, y: 3 },
        }).setOrigin(0.5, 1);
      }
    }
  }

  private centre(c: BuildingCluster): { x: number; y: number } {
    return { x: c.x * this.tileSize, y: c.y * this.tileSize };
  }

  /** The symbol under a world position (pixels), if this level is shown. */
  at(world: MapPoint): BuildingCluster | undefined {
    if (!this.visible) return undefined;
    const { zoom } = this.scene.cameras.main;
    return this.clusters
      .map((c) => {
        const { x, y } = this.centre(c);
        return { c, distance: Math.hypot(world.x - x, world.y - y) * zoom };
      })
      .filter(({ c, distance }) => distance <= radiusOf(c) + 4)
      .sort((a, b) => a.distance - b.distance)[0]?.c;
  }
}
