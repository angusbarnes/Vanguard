import * as Phaser from 'phaser';
import {
  gameTimeAt,
  positionAt,
  tileCentre,
  type GameClock,
  type MapPoint,
} from '@vanguard/game-engine';
import type { TileBounds } from '@vanguard/shared';
import { MANIFEST_KEY, type AssetManifest } from '../assets/manifest';
import type {
  GameBridge,
  MapBuilding,
  MapMode,
  MapTarget,
  Pointing,
  TileCoordinate,
} from '../bridge';
import { CameraController, type Grab } from '../camera/CameraController';
import { detailAt, NEAR_MIN_ZOOM } from '../lod';
import { tilesInView } from '../map/area';
import type { WorldMapData } from '../map/WorldMapData';
import { ArmyLayer } from '../rendering/ArmyLayer';
import { BattleLayer } from '../rendering/BattleLayer';
import { BuildingLayer } from '../rendering/BuildingLayer';
import { ClusterLayer } from '../rendering/ClusterLayer';
import { ConvoyLayer } from '../rendering/ConvoyLayer';
import { BuilderLayer } from '../rendering/BuilderLayer';
import { GraveLayer } from '../rendering/GraveLayer';
import { LandLayer } from '../rendering/LandLayer';
import { LinkLayer } from '../rendering/LinkLayer';
import { NamePlates } from '../rendering/NamePlates';
import { PlacementLayer } from '../rendering/PlacementLayer';
import { ProductLayer } from '../rendering/ProductLayer';
import { TerrainLayer } from '../rendering/TerrainLayer';

export const REGISTRY_WORLD = 'world-map-data';
export const REGISTRY_BRIDGE = 'game-bridge';

/**
 * Tiles around the view that are fetched as well, so that they are there when
 * the map moves. More than any building looks for deposits.
 */
const VIEW_MARGIN = 8;
const BACKGROUND = '#0b1016';
const SELECTION_COLOUR = 0xf0c052;

const DEPTH = {
  terrain: 0,
  /** Below the deposits, which show where a mine can stand. */
  shade: 5,
  resources: 10,
  /** The land of players, and its borders. */
  land: 11,
  borders: 12,
  /** Circles around what is selected. */
  regions: 13,
  buildings: 15,
  flags: 16,
  progress: 17,
  alerts: 18,
  builders: 19,
  hover: 20,
  links: 28,
  products: 29,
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
/**
 * The world map: terrain and deposits in chunks, buildings or whole settlements, land and
 * borders, builders, the ways of goods, convoys, armies, battles, graves, name plates, hover and selection highlights. Purely
 * presentational: it renders the server's snapshot and reports what the player
 * points at; it decides nothing.
 */
export class WorldScene extends Phaser.Scene {
  private world!: WorldMapData;
  private bridge!: GameBridge;
  private tileSize = 32;
  private cameraController!: CameraController;
  private terrainLayer!: TerrainLayer;
  private buildingLayer!: BuildingLayer;
  private clusterLayer!: ClusterLayer;
  private landLayer!: LandLayer;
  private regionLines!: Phaser.GameObjects.Graphics;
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
  private linkLayer!: LinkLayer;
  private productLayer!: ProductLayer;
  private selectedBattle: string | null = null;
  private selectedArmy: string | null = null;
  private selectedConvoy: string | null = null;
  /** To be shown as soon as the map hears about it: it may be brand new. */
  private awaitedArmy: string | null = null;
  private placement!: PlacementLayer;
  private mode: MapMode = null;
  /** What the pointer is on, while it gives an order or drags an army. */
  private aim: MapTarget | null = null;
  /** The detail view: deposits, the ways that goods take, and what is being made. */
  private showDetails = false;
  /** What the layers were last told is in view. */
  private view = '';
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

    this.terrainLayer = new TerrainLayer(this, manifest, this.world, {
      terrain: DEPTH.terrain,
      deposits: DEPTH.resources,
    });
    this.landLayer = new LandLayer(this, this.tileSize, {
      tint: DEPTH.land,
      lines: DEPTH.borders,
    });
    this.regionLines = this.add.graphics().setDepth(DEPTH.regions);
    this.buildingLayer = new BuildingLayer(this, manifest, DEPTH);
    this.clusterLayer = new ClusterLayer(this, this.tileSize, DEPTH.names);
    this.hoverBox = this.add.graphics().setDepth(DEPTH.hover);
    this.selectionBox = this.add.graphics().setDepth(DEPTH.selection);
    this.armyLayer = new ArmyLayer(this, manifest, DEPTH.armies);
    this.convoyLayer = new ConvoyLayer(this, manifest, DEPTH.convoys);
    this.battleLayer = new BattleLayer(this, manifest, DEPTH.battles);
    this.builderLayer = new BuilderLayer(this, manifest, DEPTH.builders);
    this.graveLayer = new GraveLayer(this, manifest, DEPTH.graves);
    this.linkLayer = new LinkLayer(this, this.tileSize, DEPTH.links);
    this.productLayer = new ProductLayer(this, manifest, DEPTH.products);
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
      if (!pointer.rightButtonDown() || (this.mode && this.mode.kind !== 'order')) return;
      const army = this.armyLayer.get(this.selectedArmy);
      if (army?.own) {
        this.order(army.id, this.cameraController.pointerToWorld(pointer), 'click');
      }
    });
    this.input.on(Phaser.Input.Events.GAME_OUT, () => this.setHovered(null));
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);

    this.unsubscribers.push(
      this.world.subscribe(() => {
        this.terrainLayer.update();
        this.placement.paint();
      }),
      this.bridge.on('view.showDetails', (show) => {
        this.showDetails = show;
        this.linkLayer.setShowAll(show);
        this.updateDetails();
      }),
      this.bridge.on('view.links', (links) => this.linkLayer.setLinks(links)),
      this.bridge.on('view.buildings', (buildings) => {
        this.buildings = buildings;
        this.buildingLayer.setBuildings(buildings);
        this.clusterLayer.setBuildings(buildings);
        this.drawRegions();
        this.drawProgress();
        this.namePlates.setBuildings(buildings);
        this.builderLayer.setBuildings(buildings);
        this.productLayer.setBuildings(buildings);
      }),
      this.bridge.on('view.land', (land) => this.landLayer.setLand(land)),
      this.bridge.on('view.settlements', (all) => this.clusterLayer.setSettlements(all)),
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
    this.updateView();
    this.landLayer.update();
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

  /** Tells the layers what is in view, and the map what it needs for that. */
  private updateView(): void {
    const camera = this.cameras.main;
    const far = detailAt(camera.zoom) === 'far';
    const area: TileBounds | null = far ? null : tilesInView(camera, this.tileSize, VIEW_MARGIN);
    const view = JSON.stringify(area);
    if (view === this.view) return;
    this.view = view;
    this.world.look(area);
    this.terrainLayer.setArea(area);
    this.buildingLayer.setArea(area);
    this.landLayer.setArea(area);
    this.productLayer.setArea(area);
    this.drawProgress();
  }

  /** How far the selected building reaches with each of its abilities. */
  private drawRegions(): void {
    const g = this.regionLines.clear();
    if (detailAt(this.cameras.main.zoom) === 'far') return;
    const circle = (b: MapBuilding, radius: number, colour: number) => {
      const { x, y } = this.tileCentre(b);
      g.fillStyle(colour, 0.08).fillCircle(x, y, radius * this.tileSize);
      g.lineStyle(1.5 / this.cameras.main.zoom, colour, 0.7);
      g.strokeCircle(x, y, radius * this.tileSize);
    };
    const b = this.selected && this.buildings.find((other) => sameTile(other, this.selected));
    if (!b) return;
    if (b.radius !== null) circle(b, b.radius, b.colour);
    if (b.defensiveRadius !== null) circle(b, b.defensiveRadius, DEFENCE_COLOUR);
    if (b.reach !== null) circle(b, b.reach, REACH_COLOUR);
  }

  private drawProgress(): void {
    this.sinceProgressDrawn = 0;
    if (this.clock) this.buildingLayer.drawProgress(this.now());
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
    this.linkLayer.setHovered(tile);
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
    if (this.mode?.kind === 'link') {
      const tile = this.tileAt(p.x, p.y);
      if (tile) this.bridge.emit('link.chosen', tile);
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
    const cluster = here.length === 0 && this.clusterLayer.at(p);
    if (cluster) {
      // Single buildings cannot be told apart from here: go and see.
      this.cameraController.centreOn(
        { x: cluster.x * this.tileSize, y: cluster.y * this.tileSize },
        NEAR_MIN_ZOOM,
      );
      return;
    }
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
    this.linkLayer.setLinking(mode?.kind === 'link' ? mode : null);
    this.updateDetails();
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
    if (!sameTile(tile, this.selected) || hadOther) {
      this.selected = tile;
      this.drawBox(this.selectionBox, tile, SELECTION_COLOUR, 1, 3);
      this.linkLayer.setSelected(tile);
      this.drawRegions();
    }
    // Also when it is pressed again: what the interface shows may have moved on.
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
    this.clusterLayer.setVisible(detailAt(zoom) === 'far');
    this.clusterLayer.redraw();
    this.updateView();
    this.updateDetails();
    this.landLayer.setZoom(zoom);
    this.linkLayer.redraw();
    this.buildingLayer.redraw();
    this.drawRegions();
    this.drawProgress();
    this.battleLayer.redraw();
    this.graveLayer.redraw();
    this.namePlates.onZoomChanged();
    this.placement.redraw();
    this.bridge.emit('camera.zoomed', zoom);
  }

  private updateDetails(): void {
    const near = detailAt(this.cameras.main.zoom) === 'near';
    // While placing a mine, its deposits are shown from further away.
    const wanted = this.mode?.kind === 'place' ? this.mode.resources : [];
    this.terrainLayer.setDeposits(
      wanted.length > 0 ? wanted : this.showDetails && near ? 'all' : 'none',
    );
    this.productLayer.setVisible(this.showDetails && near);
  }

  private onResize(): void {
    this.cameraController.onResize();
  }
}

function sameTile(a: TileCoordinate | null, b: TileCoordinate | null): boolean {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y);
}
