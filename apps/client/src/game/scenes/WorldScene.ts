import * as Phaser from 'phaser';
import {
  gameTimeAt,
  positionAt,
  tileCentre,
  type GameClock,
  type MapPoint,
} from '@vanguard/game-engine';
import { CONSTRUCTION_FRAME, MANIFEST_KEY, TEXTURES, type AssetManifest } from '../assets/manifest';
import type {
  GameBridge,
  MapBuilding,
  MapMode,
  MapTarget,
  Period,
  Pointing,
  TileCoordinate,
} from '../bridge';
import { CameraController, type Grab } from '../camera/CameraController';
import type { WorldMapData } from '../map/WorldMapData';
import { ArmyLayer } from '../rendering/ArmyLayer';
import { BattleLayer } from '../rendering/BattleLayer';
import { ConvoyLayer } from '../rendering/ConvoyLayer';
import { BuilderLayer } from '../rendering/BuilderLayer';
import { GraveLayer } from '../rendering/GraveLayer';
import { NamePlates } from '../rendering/NamePlates';
import { PlacementLayer } from '../rendering/PlacementLayer';

export const REGISTRY_WORLD = 'world-map-data';
export const REGISTRY_BRIDGE = 'game-bridge';

/** Below this zoom the map is simplified: resource icons are hidden (spec 17.2). */
const RESOURCE_ICON_MIN_ZOOM = 0.5;
/** While placing a mine, its deposits are shown from further away. */
const PLACING_ICON_MIN_ZOOM = 0.25;
const BACKGROUND = '#0b1016';
const SELECTION_COLOUR = 0xf0c052;

const DEPTH = {
  terrain: 0,
  /** Below the deposits, which show where a mine can stand. */
  shade: 5,
  resources: 10,
  regions: 12,
  buildings: 15,
  flags: 16,
  progress: 17,
  alerts: 18,
  builders: 19,
  hover: 20,
  selection: 30,
  graves: 33,
  /** Below the armies, which often stand beside a capital. */
  names: 35,
  convoys: 37,
  armies: 40,
  battles: 50,
  placing: 60,
} as const;

const PROGRESS_REDRAW_MS = 500;
const DEFENCE_COLOUR = 0x9fc4e8;
const REACH_COLOUR = 0xf2d58a;
const BAR_COLOUR = { good: 0x7fc47a, low: 0xf2a33c, critical: 0xe0523c, repair: 0x9fc4e8 } as const;
const MIN_FLAG_PIXELS = 9;
const MIN_ALERT_PIXELS = 11;

/**
 * The world map: terrain tilemap, resource deposit markers, buildings, capital
 * regions, builders, convoys, armies, battles, graves, name plates, hover and selection highlights. Purely
 * presentational: it renders the server's snapshot and reports what the player
 * points at; it decides nothing.
 */
export class WorldScene extends Phaser.Scene {
  private world!: WorldMapData;
  private bridge!: GameBridge;
  private tileSize = 32;
  private cameraController!: CameraController;
  private resourceLayer!: Phaser.GameObjects.Container;
  private buildingLayer!: Phaser.GameObjects.Container;
  private regionLines!: Phaser.GameObjects.Graphics;
  private flags!: Phaser.GameObjects.Graphics;
  private progressBars!: Phaser.GameObjects.Graphics;
  private storageAlerts!: Phaser.GameObjects.Graphics;
  private hoverBox!: Phaser.GameObjects.Graphics;
  private selectionBox!: Phaser.GameObjects.Graphics;
  private hovered: TileCoordinate | null = null;
  private selected: TileCoordinate | null = null;
  private namePlates!: NamePlates;
  private armyLayer!: ArmyLayer;
  private convoyLayer!: ConvoyLayer;
  private battleLayer!: BattleLayer;
  private builderLayer!: BuilderLayer;
  private graveLayer!: GraveLayer;
  private selectedBattle: string | null = null;
  private selectedArmy: string | null = null;
  private selectedConvoy: string | null = null;
  /** To be shown as soon as the map hears about it: it may be brand new. */
  private awaitedArmy: string | null = null;
  private placement!: PlacementLayer;
  private mode: MapMode = null;
  /** What the pointer is on, while it gives an order or drags an army. */
  private aim: MapTarget | null = null;
  private showResources = false;
  /** The only deposits that are visible, while placing a building that needs one. */
  private iconFilter = '';
  private buildings: readonly MapBuilding[] = [];
  private clock: GameClock | null = null;
  private sinceProgressDrawn = 0;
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
    this.regionLines = this.add.graphics().setDepth(DEPTH.regions);
    this.buildingLayer = this.add.container(0, 0).setDepth(DEPTH.buildings);
    this.flags = this.add.graphics().setDepth(DEPTH.flags);
    this.progressBars = this.add.graphics().setDepth(DEPTH.progress);
    this.storageAlerts = this.add.graphics().setDepth(DEPTH.alerts);
    this.hoverBox = this.add.graphics().setDepth(DEPTH.hover);
    this.selectionBox = this.add.graphics().setDepth(DEPTH.selection);
    this.armyLayer = new ArmyLayer(this, manifest, DEPTH.armies);
    this.convoyLayer = new ConvoyLayer(this, manifest, DEPTH.convoys);
    this.battleLayer = new BattleLayer(this, manifest, DEPTH.battles);
    this.builderLayer = new BuilderLayer(this, manifest, DEPTH.builders);
    this.graveLayer = new GraveLayer(this, manifest, DEPTH.graves);
    this.namePlates = new NamePlates(this, this.tileSize, DEPTH.names);
    this.placement = new PlacementLayer(this, manifest, this.world, {
      shade: DEPTH.shade,
      ghost: DEPTH.placing,
    });

    const worldWidth = this.world.width * this.tileSize;
    const worldHeight = this.world.height * this.tileSize;
    this.cameras.main.setBackgroundColor(BACKGROUND).setRoundPixels(true);
    this.cameraController = new CameraController(this, {
      worldWidth,
      worldHeight,
      onClick: (p, pointer) => this.onClick(p, pointer.wasTouch),
      grab: (p, pointer) => this.grabArmy(p, pointer.wasTouch),
      onZoomChanged: (zoom) => this.onZoomChanged(zoom),
    });
    this.cameraController.reset();
    this.onZoomChanged(this.cameras.main.zoom);

    this.input.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer) => {
      if (pointer.wasTouch) return; // A finger does not hover.
      const p = this.cameraController.pointerToWorld(pointer);
      this.setHovered(this.tileAt(p.x, p.y));
      if (this.mode?.kind === 'order' && !this.mode.target) this.setAim(this.targetAt(p));
    });
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
      // Right-click sends the selected army, without pressing Move first.
      if (!pointer.rightButtonDown() || this.mode?.kind === 'place') return;
      const army = this.armyLayer.get(this.selectedArmy);
      if (army?.own) {
        this.order(army.id, this.cameraController.pointerToWorld(pointer), 'click');
      }
    });
    this.input.on(Phaser.Input.Events.GAME_OUT, () => this.setHovered(null));
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);

    this.unsubscribers.push(
      this.bridge.on('view.showResources', (show) => {
        this.showResources = show;
        this.updateResourceVisibility();
      }),
      this.bridge.on('view.buildings', (buildings) => {
        this.buildings = buildings;
        this.drawBuildings(manifest);
        this.namePlates.setBuildings(buildings);
        this.builderLayer.setBuildings(buildings);
      }),
      this.bridge.on('view.clock', (clock) => {
        this.clock = clock;
        this.drawProgress();
      }),
      this.bridge.on('view.armies', (armies) => {
        this.armyLayer.setArmies(armies);
        if (!this.armyLayer.get(this.selectedArmy)) this.selectedArmy = null;
        if (this.awaitedArmy) this.showArmy(this.awaitedArmy);
      }),
      this.bridge.on('view.convoys', (convoys) => {
        this.convoyLayer.setConvoys(convoys);
        if (!this.convoyLayer.get(this.selectedConvoy)) this.selectedConvoy = null;
      }),
      this.bridge.on('view.battles', (battles) => this.battleLayer.setBattles(battles)),
      this.bridge.on('view.graves', (graves) => this.graveLayer.setGraves(graves)),
      this.bridge.on('view.mode', (mode) => this.setMode(mode)),
      this.bridge.on('view.insets', (insets) => {
        this.cameraController.setInsets(insets);
        this.keepSelectionInView();
      }),
      this.bridge.on('view.focus', ({ tile, minZoom }) =>
        this.cameraController.centreOn(
          this.tileCentre(tile),
          Math.max(minZoom, this.cameras.main.zoom),
        ),
      ),
      this.bridge.on('view.selectArmy', (id) => this.showArmy(id)),
      this.bridge.on('view.selectConvoy', (id) => {
        const convoy = this.convoyLayer.get(id);
        if (!convoy) return;
        this.selectConvoy(id, false);
        this.reveal(positionAt(convoy.leg, this.now()));
      }),
      this.bridge.on('view.selectBattle', ({ id, location }) => {
        this.selectBattle(id, false);
        this.reveal(location);
      }),
      this.bridge.on('view.zoomStep', (direction) => this.cameraController.zoomStep(direction)),
      this.bridge.on('view.reset', () => this.cameraController.reset()),
      this.bridge.on('view.select', (tile) => {
        this.select(tile, false);
        if (tile) this.cameraController.reveal(this.tileCentre(tile));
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
    if (this.clock) {
      this.convoyLayer.draw(this.now(), this.selectedConvoy);
      this.armyLayer.draw(
        this.now(),
        this.selectedArmy,
        this.aim && { ...this.aim, hostile: this.isHostile(this.aim) },
      );
      this.builderLayer.draw(this.now(), this.clock.paused);
    }
    this.sinceProgressDrawn += delta;
    if (this.sinceProgressDrawn >= PROGRESS_REDRAW_MS) this.drawProgress();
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
        icon.setData('resource', deposit.resourceId);
        if (!single) icon.setScale(0.8);
        this.resourceLayer.add(icon);
      });
    }
  }

  private drawBuildings(manifest: AssetManifest): void {
    this.buildingLayer.removeAll(true);
    for (const b of this.buildings) {
      const frame =
        manifest.buildings.frames[b.underConstruction ? CONSTRUCTION_FRAME : b.buildingType];
      const { x, y } = this.tileCentre(b);
      if (frame !== undefined) {
        this.buildingLayer.add(this.add.image(x, y, TEXTURES.buildings, frame));
      }
    }
    this.drawRegions();
    this.drawFlags();
    this.drawProgress();
  }

  /**
   * Flag in the owner's colour in each building's corner. It never gets smaller than
   * MIN_FLAG_PIXELS on screen, so buildings stay visible on the zoomed-out map,
   * and it also marks buildings that have no art yet.
   */
  private drawFlags(): void {
    const g = this.flags.clear();
    const zoom = this.cameras.main.zoom;
    const size = Math.max(7, MIN_FLAG_PIXELS / zoom);
    const border = 1 / Math.min(1, zoom);
    for (const b of this.buildings) {
      const right = (b.x + 1) * this.tileSize - 1;
      const top = b.y * this.tileSize + 1;
      g.fillStyle(0x1b1a12, 1).fillRect(right - size, top, size, size);
      g.fillStyle(b.colour, 1);
      g.fillRect(right - size + border, top + border, size - 2 * border, size - 2 * border);
    }
  }

  private drawRegions(): void {
    const g = this.regionLines.clear();
    const circle = (b: MapBuilding, radius: number, colour: number) => {
      const { x, y } = this.tileCentre(b);
      g.fillStyle(colour, 0.08).fillCircle(x, y, radius * this.tileSize);
      g.lineStyle(1.5 / this.cameras.main.zoom, colour, 0.7);
      g.strokeCircle(x, y, radius * this.tileSize);
    };
    for (const b of this.buildings) {
      if (b.radius !== null) circle(b, b.radius, b.colour);
      if (b.defensiveRadius !== null && sameTile(b, this.selected)) {
        circle(b, b.defensiveRadius, DEFENCE_COLOUR);
      }
      if (b.reach !== null && sameTile(b, this.selected)) {
        circle(b, b.reach, REACH_COLOUR);
      }
    }
  }

  /** Construction and repairs in progress, and the health of damaged buildings, stacked. */
  private drawProgress(): void {
    this.sinceProgressDrawn = 0;
    this.progressBars.clear();
    this.storageAlerts.clear();
    if (!this.clock) return;
    const now = gameTimeAt(this.clock, performance.now());
    this.drawStorageAlerts(now);
    for (const b of this.buildings) {
      let row = 0;
      const project = (period: Period | null, colour: number) => {
        if (!period || now < period.startsAt) return; // Waits for a builder.
        const total = Math.max(1, period.completesAt - period.startsAt);
        this.drawBar(b, row++, (now - period.startsAt) / total, colour);
      };
      if (b.underConstruction) project(b.construction, BAR_COLOUR.good);
      project(b.repair, BAR_COLOUR.repair);
      if (b.health < 1) {
        const { good, low, critical } = BAR_COLOUR;
        this.drawBar(b, row, b.health, b.health > 0.6 ? good : b.health > 0.3 ? low : critical);
      }
    }
  }

  /** A bar along the bottom of a tile. `row` counts upwards, `value` goes from 0 to 1. */
  private drawBar(tile: TileCoordinate, row: number, value: number, colour: number): void {
    const t = this.tileSize;
    const x = tile.x * t + 3;
    const y = (tile.y + 1) * t - 6 - row * 5;
    const g = this.progressBars;
    g.fillStyle(0x1b1a12, 0.9).fillRect(x, y, t - 6, 4);
    g.fillStyle(colour, 1);
    g.fillRect(x + 1, y + 1, (t - 8) * Phaser.Math.Clamp(value, 0, 1), 2);
  }

  /**
   * An amber "!" in the corner opposite the owner flag of each building whose
   * storage is full, because everything it produces from then on is lost.
   */
  private drawStorageAlerts(now: number): void {
    const g = this.storageAlerts;
    const size = Math.max(12, MIN_ALERT_PIXELS / this.cameras.main.zoom);
    const r = size / 2;
    for (const b of this.buildings) {
      if (b.fullAt === null || b.fullAt > now) continue;
      const x = b.x * this.tileSize + r;
      const y = (b.y + 1) * this.tileSize - r;
      g.fillStyle(0x1b1a12, 1).fillCircle(x, y, r);
      g.fillStyle(0xf2a33c, 1).fillCircle(x, y, r * 0.84);
      g.fillStyle(0x1b1a12, 1);
      g.fillRect(x - r * 0.13, y - r * 0.55, r * 0.26, r * 0.65);
      g.fillRect(x - r * 0.13, y + r * 0.28, r * 0.26, r * 0.26);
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
    this.placement.setHovered(tile);
    this.drawBox(this.hoverBox, tile, 0xffffff, 0.6, 1);
    this.bridge.emit('tile.hovered', tile);
  }

  private now(): number {
    return this.clock ? gameTimeAt(this.clock, performance.now()) : 0;
  }

  /**
   * Battles, armies, convoys and graves come before the tile beneath them. Several can be in one
   * place, on top of a building, so clicking there again goes on to the next
   * one and finally to the tile.
   */
  private onClick(p: MapPoint, touch: boolean): void {
    if (this.mode?.kind === 'order') {
      this.order(this.mode.armyId, p, touch ? 'touch' : 'click');
      return;
    }
    if (this.mode?.kind === 'place') {
      const tile = this.tileAt(p.x, p.y);
      if (tile) this.bridge.emit('place.chosen', tile);
      return;
    }
    const battle = this.battleLayer.at(p);
    const here = [
      ...(battle ? [{ id: battle.id, select: () => this.selectBattle(battle.id) }] : []),
      ...this.armyLayer
        .at(p, this.now())
        .map(({ id }) => ({ id, select: () => this.selectArmy(id) })),
      ...this.convoyLayer
        .at(p, this.now())
        .map(({ id }) => ({ id, select: () => this.selectConvoy(id) })),
      ...this.graveLayer.at(p).map(({ id }) => ({ id, select: () => this.selectBattle(id) })),
    ];
    const current = this.selectedBattle ?? this.selectedArmy ?? this.selectedConvoy;
    const next = here[here.findIndex((h) => h.id === current) + 1];
    if (next) next.select();
    else this.select(this.tileAt(p.x, p.y));
  }

  private setMode(mode: MapMode): void {
    this.mode = mode;
    const placing = mode?.kind === 'place' ? mode : null;
    this.setAim(mode?.kind === 'order' ? mode.target : null);
    if (mode?.kind === 'order') this.selectArmy(mode.armyId, false);
    this.placement.setPlacing(placing);
    this.updateResourceVisibility();
    this.input.setDefaultCursor(mode ? 'crosshair' : 'default');
  }

  private order(armyId: string, p: MapPoint, how: Pointing): void {
    const target = this.targetAt(p);
    if (target) this.bridge.emit('order.targeted', { armyId, target, how });
  }

  /**
   * An own army can be dragged to where it should go. With a finger only once
   * it is selected, so that moving the map does not send armies away.
   */
  private grabArmy(p: MapPoint, touch: boolean): Grab | null {
    if (this.mode) return null;
    const army = this.armyLayer.at(p, this.now()).find((a) => a.own);
    if (!army || (touch && army.id !== this.selectedArmy)) return null;
    return {
      move: (to) => {
        if (this.selectedArmy !== army.id) this.selectArmy(army.id);
        this.aim = this.targetAt(to);
      },
      drop: (to) => {
        this.aim = null;
        this.order(army.id, to, 'drag');
      },
      cancel: () => (this.aim = null),
    };
  }

  /** The place under a point, and what of other players is there. */
  private targetAt(p: MapPoint): MapTarget | null {
    const at = this.destinationAt(p);
    if (!at) return null;
    const now = this.now();
    const battleId = this.battleLayer.at(p)?.id;
    const armyId = this.armyLayer.at(p, now).find((a) => !a.own)?.id;
    const convoyId = this.convoyLayer.at(p, now).find((c) => !c.own)?.id;
    return {
      ...at,
      ...(battleId && { battleId }),
      ...(armyId && { armyId }),
      ...(convoyId && { convoyId }),
    };
  }

  private isHostile(target: MapTarget): boolean {
    const tile = this.tileAt(target.x * this.tileSize, target.y * this.tileSize);
    return (
      !!(target.battleId ?? target.armyId ?? target.convoyId) ||
      this.buildings.some((b) => !b.own && sameTile(b, tile))
    );
  }

  /** In tiles. A tile with a building means its centre, so that armies can go inside. */
  private destinationAt(p: MapPoint): MapPoint | null {
    const tile = this.tileAt(p.x, p.y);
    if (!tile) return null;
    if (this.buildings.some((b) => sameTile(b, tile))) return tileCentre(tile);
    const round = (n: number) => Math.round((n / this.tileSize) * 100) / 100;
    return { x: round(p.x), y: round(p.y) };
  }

  private setAim(aim: MapTarget | null): void {
    this.aim = aim;
    this.bridge.emit('order.aimed', aim);
  }

  private showArmy(id: string): void {
    const army = this.armyLayer.get(id);
    this.awaitedArmy = army ? null : id;
    if (!army) return;
    this.selectArmy(id, false);
    this.reveal(positionAt(army.leg, this.now()));
  }

  /** Moves the camera only if the place is out of sight, or behind a panel. */
  private reveal({ x, y }: MapPoint): void {
    this.cameraController.reveal({ x: x * this.tileSize, y: y * this.tileSize });
  }

  /** A panel that opens must not hide what it is about. */
  private keepSelectionInView(): void {
    if (this.mode) return;
    const now = this.now();
    const moving =
      this.armyLayer.get(this.selectedArmy) ?? this.convoyLayer.get(this.selectedConvoy);
    const battle = this.battleLayer.get(this.selectedBattle);
    if (moving) this.reveal(positionAt(moving.leg, now));
    else if (battle) this.reveal(battle.location);
    else if (this.selected) this.reveal(tileCentre(this.selected));
  }

  private selectArmy(id: string, notify = true): void {
    this.select(null, false);
    this.selectedArmy = id;
    if (notify) this.bridge.emit('army.selected', id);
  }

  private selectConvoy(id: string, notify = true): void {
    this.select(null, false);
    this.selectedConvoy = id;
    if (notify) this.bridge.emit('convoy.selected', id);
  }

  private selectBattle(id: string, notify = true): void {
    this.select(null, false);
    this.selectedBattle = id;
    this.battleLayer.select(id);
    this.graveLayer.select(id);
    if (notify) this.bridge.emit('battle.selected', id);
  }

  private select(tile: TileCoordinate | null, notify = true): void {
    const hadOther =
      this.selectedArmy !== null || this.selectedBattle !== null || this.selectedConvoy !== null;
    this.awaitedArmy = null;
    this.selectedArmy = null;
    this.selectedConvoy = null;
    this.selectedBattle = null;
    this.battleLayer.select(null);
    this.graveLayer.select(null);
    if (sameTile(tile, this.selected) && !hadOther) return;
    this.selected = tile;
    this.drawBox(this.selectionBox, tile, SELECTION_COLOUR, 1, 3);
    this.drawRegions();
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
    this.drawBox(this.selectionBox, this.selected, SELECTION_COLOUR, 1, 3);
    this.updateResourceVisibility();
    this.drawRegions();
    this.drawFlags();
    this.drawProgress();
    this.battleLayer.redraw();
    this.graveLayer.redraw();
    this.namePlates.onZoomChanged();
    this.placement.redraw();
    this.bridge.emit('camera.zoomed', zoom);
  }

  private updateResourceVisibility(): void {
    const { zoom } = this.cameras.main;
    const wanted = this.mode?.kind === 'place' ? this.mode.resources : [];
    const filter = wanted.join();
    if (filter !== this.iconFilter) {
      this.iconFilter = filter;
      this.resourceLayer.iterate((icon: Phaser.GameObjects.Image) =>
        icon.setVisible(!filter || wanted.includes(icon.getData('resource') as string)),
      );
    }
    this.resourceLayer.setVisible(
      filter ? zoom >= PLACING_ICON_MIN_ZOOM : this.showResources && zoom >= RESOURCE_ICON_MIN_ZOOM,
    );
  }

  private onResize(): void {
    this.cameraController.onResize();
  }
}

function sameTile(a: TileCoordinate | null, b: TileCoordinate | null): boolean {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y);
}
