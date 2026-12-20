import * as Phaser from 'phaser';
import { MANIFEST_KEY, TEXTURES, type AssetManifest } from '../assets/manifest';
import type { GameBridge, TileCoordinate } from '../bridge';
import { CameraController } from '../camera/CameraController';
import type { WorldMapData } from '../map/WorldMapData';

export const REGISTRY_WORLD = 'world-map-data';
export const REGISTRY_BRIDGE = 'game-bridge';

/** Below this zoom the map is simplified: resource icons are hidden (spec 17.2). */
const RESOURCE_ICON_MIN_ZOOM = 0.5;

const DEPTH = { terrain: 0, resources: 10, hover: 20, selection: 30 } as const;

/**
 * The world map: terrain tilemap, resource deposit markers, hover and
 * selection highlights. Purely presentational: it renders the server's
 * snapshot and reports what the player points at; it decides nothing.
 */
export class WorldScene extends Phaser.Scene {
  private world!: WorldMapData;
  private bridge!: GameBridge;
  private tileSize = 32;
  private cameraController!: CameraController;
  private resourceLayer!: Phaser.GameObjects.Container;
  private hoverBox!: Phaser.GameObjects.Graphics;
  private selectionBox!: Phaser.GameObjects.Graphics;
  private hovered: TileCoordinate | null = null;
  private selected: TileCoordinate | null = null;
  private showResources = true;
  private unsubscribers: (() => void)[] = [];

  constructor() {
    super('world');
  }

  create(): void {
    this.world = this.registry.get(REGISTRY_WORLD) as WorldMapData;
    this.bridge = this.registry.get(REGISTRY_BRIDGE) as GameBridge;
    const manifest = this.registry.get(MANIFEST_KEY) as AssetManifest;
    this.tileSize = manifest.tileSize;

    this.createTerrain(manifest);
    this.createResources(manifest);
    this.hoverBox = this.add.graphics().setDepth(DEPTH.hover);
    this.selectionBox = this.add.graphics().setDepth(DEPTH.selection);

    const worldWidth = this.world.width * this.tileSize;
    const worldHeight = this.world.height * this.tileSize;
    this.cameras.main.setBackgroundColor('#0f1511').setRoundPixels(true);
    this.cameraController = new CameraController(this, {
      worldWidth,
      worldHeight,
      onClick: (p) => this.select(this.tileAt(p.x, p.y)),
      onZoomChanged: (zoom) => this.onZoomChanged(zoom),
    });
    this.cameraController.reset();
    this.onZoomChanged(this.cameras.main.zoom);

    this.input.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer) => {
      const p = this.cameraController.pointerToWorld(pointer);
      this.setHovered(this.tileAt(p.x, p.y));
    });
    this.input.on(Phaser.Input.Events.GAME_OUT, () => this.setHovered(null));
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);

    this.unsubscribers.push(
      this.bridge.on('view.showResources', (show) => {
        this.showResources = show;
        this.updateResourceVisibility();
      }),
      this.bridge.on('view.zoomStep', (direction) => this.cameraController.zoomStep(direction)),
      this.bridge.on('view.reset', () => this.cameraController.reset()),
      this.bridge.on('view.select', (tile) => {
        this.select(tile, false);
        if (tile) this.cameraController.centreOn(this.tileCentre(tile));
      }),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubscribers.forEach((off) => off());
      this.cameraController.destroy();
      this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize, this);
    });
  }

  override update(_time: number, delta: number): void {
    this.cameraController.update(delta);
  }

  private createTerrain(manifest: AssetManifest): void {
    const rows: number[][] = [];
    for (let y = 0; y < this.world.height; y++) {
      const row: number[] = [];
      for (let x = 0; x < this.world.width; x++) {
        // Unknown terrain (no frame in the manifest) renders as an empty tile.
        row.push(manifest.terrain.frames[this.world.terrainAt(x, y) ?? ''] ?? -1);
      }
      rows.push(row);
    }
    const map = this.make.tilemap({
      data: rows,
      tileWidth: this.tileSize,
      tileHeight: this.tileSize,
    });
    const tileset = map.addTilesetImage(
      TEXTURES.terrain,
      TEXTURES.terrain,
      this.tileSize,
      this.tileSize,
    );
    if (!tileset) throw new Error('Could not create terrain tileset');
    map.createLayer(0, tileset, 0, 0)?.setDepth(DEPTH.terrain);
  }

  /** One icon per deposit; tiles with several deposits show them in quadrants. */
  private createResources(manifest: AssetManifest): void {
    this.resourceLayer = this.add.container(0, 0).setDepth(DEPTH.resources);
    const t = this.tileSize;
    for (const { x, y, deposits } of this.world.tilesWithDeposits()) {
      deposits.forEach((deposit, i) => {
        const frame = manifest.resources.frames[deposit.resourceId];
        if (frame === undefined) return;
        const single = deposits.length === 1;
        const ox = single ? t / 2 : t / 4 + (i % 2) * (t / 2);
        const oy = single ? t / 2 : t / 4 + Math.floor(i / 2) * (t / 2);
        const icon = this.add.image(x * t + ox, y * t + oy, TEXTURES.resources, frame);
        if (!single) icon.setScale(0.8);
        this.resourceLayer.add(icon);
      });
    }
  }

  private tileAt(worldX: number, worldY: number): TileCoordinate | null {
    const x = Math.floor(worldX / this.tileSize);
    const y = Math.floor(worldY / this.tileSize);
    return this.world.inBounds(x, y) ? { x, y } : null;
  }

  private tileCentre(tile: TileCoordinate): { x: number; y: number } {
    return { x: (tile.x + 0.5) * this.tileSize, y: (tile.y + 0.5) * this.tileSize };
  }

  private setHovered(tile: TileCoordinate | null): void {
    if (sameTile(tile, this.hovered)) return;
    this.hovered = tile;
    this.drawBox(this.hoverBox, tile, 0xffffff, 0.6, 1);
    this.bridge.emit('tile.hovered', tile);
  }

  private select(tile: TileCoordinate | null, notify = true): void {
    if (sameTile(tile, this.selected)) return;
    this.selected = tile;
    this.drawBox(this.selectionBox, tile, 0xd9b45a, 1, 2);
    if (notify) this.bridge.emit('tile.selected', tile);
  }

  /** Outlines a tile with a line width that stays constant on screen. */
  private drawBox(
    g: Phaser.GameObjects.Graphics,
    tile: TileCoordinate | null,
    colour: number,
    alpha: number,
    screenWidth: number,
  ): void {
    g.clear();
    if (!tile) return;
    const w = screenWidth / this.cameras.main.zoom;
    g.lineStyle(w, colour, alpha);
    g.strokeRect(
      tile.x * this.tileSize + w / 2,
      tile.y * this.tileSize + w / 2,
      this.tileSize - w,
      this.tileSize - w,
    );
  }

  private onZoomChanged(zoom: number): void {
    this.drawBox(this.hoverBox, this.hovered, 0xffffff, 0.6, 1);
    this.drawBox(this.selectionBox, this.selected, 0xd9b45a, 1, 2);
    this.updateResourceVisibility();
    this.bridge.emit('camera.zoomed', zoom);
  }

  private updateResourceVisibility(): void {
    this.resourceLayer.setVisible(
      this.showResources && this.cameras.main.zoom >= RESOURCE_ICON_MIN_ZOOM,
    );
  }

  private onResize(): void {
    this.cameraController.onResize();
  }
}

function sameTile(a: TileCoordinate | null, b: TileCoordinate | null): boolean {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y);
}
