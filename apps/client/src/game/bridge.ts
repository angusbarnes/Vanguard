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

/** What the map needs to draw a building. */
export interface MapBuilding extends TileCoordinate {
  id: string;
  buildingType: string;
  name: string | null;
  own: boolean;
  underConstruction: boolean;
  /** Game time, ms. */
  startedAt: number;
  completesAt: number;
  /** Region outline in tiles, for active capitals. */
  radius: number | null;
  /** When its storage is full and production stops (game time, ms); own producers only. */
  fullAt: number | null;
}

/** What the map needs to draw an army. */
export interface MapArmy {
  id: string;
  own: boolean;
  size: number;
  leg: MovementLeg;
  /** Drawn as part of the battle, unless it is on its way out. */
  inBattle: boolean;
}

/** What the map needs to draw a battle in progress. */
export interface MapBattle {
  id: string;
  location: MapPoint;
  forces: readonly [{ size: number; colour: number }, { size: number; colour: number }];
}

export interface BridgeEvents {
  /** Phaser -> React */
  'tile.hovered': TileCoordinate | null;
  'tile.selected': TileCoordinate | null;
  'army.selected': string;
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
  'view.battles': readonly MapBattle[];
  /** Whether the next click chooses a destination for the selected army. */
  'view.targeting': boolean;
  'view.zoomStep': 1 | -1;
  'view.reset': undefined;
  'view.select': TileCoordinate | null;
  /** Selects an army and shows where it is. */
  'view.selectArmy': string;
  /** The same for a battle. The point is for one that is over, which has no marker. */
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
  'view.battles',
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
