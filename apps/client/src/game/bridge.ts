import type { GameClock, MapPoint, MovementLeg } from '@vanguard/game-engine';

/**
 * Typed event channel between React (UI) and Phaser (map).
 *
 * React owns management UI and server communication; Phaser owns the canvas
 * (spec 17.1). They never call into each other directly: Phaser emits what the
 * player did on the map (hover, select, camera changes) and React sends view
 * commands (toggle overlays, move the camera).
 */
export interface TileCoordinate {
  x: number;
  y: number;
}

/** From one moment in game time to another, in ms. */
export interface Period {
  startsAt: number;
  completesAt: number;
}

/** What the map needs to draw a building. */
export interface MapBuilding extends TileCoordinate {
  id: string;
  buildingType: string;
  name: string | null;
  ownerId: string;
  /** Of its owner, as 0xRRGGBB. */
  colour: number;
  underConstruction: boolean;
  /** Of its construction and of repairs, if any (game time, ms). The start of one that waits is in the future. */
  construction: Period;
  repair: Period | null;
  /** From 0 to 1. Less than 1 shows a health bar. */
  health: number;
  /** Region outline in tiles, for active capitals. */
  radius: number | null;
  /** How far its units attack, in tiles. Shown while the building is selected. */
  defensiveRadius: number | null;
  /** How far its other abilities reach, in tiles. Shown while the building is selected. */
  reach: number | null;
  /** When its storage is full and production stops (game time, ms); own producers only. */
  fullAt: number | null;
}

/** What the map needs to draw an army. */
export interface MapArmy {
  id: string;
  own: boolean;
  /** Of its owner, as 0xRRGGBB. */
  colour: number;
  size: number;
  leg: MovementLeg;
  /** Drawn as part of the battle, unless it is on its way out. */
  inBattle: boolean;
}

/** What the map needs to draw a convoy. */
export interface MapConvoy {
  id: string;
  own: boolean;
  /** Of its owner, as 0xRRGGBB. */
  colour: number;
  leg: MovementLeg;
}

/** What the map needs to draw a battle in progress. */
export interface MapBattle {
  id: string;
  location: MapPoint;
  forces: readonly [{ size: number; colour: number }, { size: number; colour: number }];
}

/** The grave a battle leaves behind. */
export interface MapGrave {
  /** Of the battle. */
  id: string;
  location: MapPoint;
}

export interface BridgeEvents {
  /** Phaser -> React */
  'tile.hovered': TileCoordinate | null;
  'tile.selected': TileCoordinate | null;
  'army.selected': string;
  'convoy.selected': string;
  /** A battle in progress, or the grave of one that is over. */
  'battle.selected': string;
  /** While choosing a destination: where the pointer is, in tiles. */
  'army.aimed': MapPoint | null;
  /** The player chose a destination for the selected army. */
  'army.targeted': MapPoint;
  'camera.zoomed': number;
  /** React -> Phaser */
  'view.showResources': boolean;
  'view.buildings': readonly MapBuilding[];
  'view.clock': GameClock;
  'view.armies': readonly MapArmy[];
  'view.convoys': readonly MapConvoy[];
  'view.battles': readonly MapBattle[];
  'view.graves': readonly MapGrave[];
  /** Whether the next click chooses a destination for the selected army. */
  'view.targeting': boolean;
  'view.zoomStep': 1 | -1;
  'view.reset': undefined;
  'view.select': TileCoordinate | null;
  /** Selects an army and shows where it is. */
  'view.selectArmy': string;
  /** The same for a convoy. */
  'view.selectConvoy': string;
  /** The same for a battle. The point is for one whose grave has been cleared. */
  'view.selectBattle': { id: string; location: MapPoint };
}

type Listener<T> = (payload: T) => void;

/**
 * Events that describe current state rather than an action. The latest value is
 * replayed to new listeners, so it does not matter whether React or the map
 * is ready first.
 */
const STATE_EVENTS: ReadonlySet<keyof BridgeEvents> = new Set([
  'view.showResources',
  'view.buildings',
  'view.clock',
  'view.armies',
  'view.convoys',
  'view.battles',
  'view.graves',
  'view.targeting',
]);

export class GameBridge {
  private listeners = new Map<keyof BridgeEvents, Set<Listener<never>>>();
  private latest = new Map<keyof BridgeEvents, unknown>();

  on<K extends keyof BridgeEvents>(event: K, listener: Listener<BridgeEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    if (this.latest.has(event)) listener(this.latest.get(event) as BridgeEvents[K]);
    return () => set.delete(listener as Listener<never>);
  }

  emit<K extends keyof BridgeEvents>(event: K, payload: BridgeEvents[K]): void {
    if (STATE_EVENTS.has(event)) this.latest.set(event, payload);
    this.listeners
      .get(event)
      ?.forEach((listener) => (listener as Listener<BridgeEvents[K]>)(payload));
  }

  clear(): void {
    this.listeners.clear();
  }
}
