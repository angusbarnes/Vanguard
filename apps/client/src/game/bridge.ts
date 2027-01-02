import type { GameClock, MapPoint, MovementLeg } from '@vanguard/game-engine';
import type { Clustered } from './clusters';
import type { Land } from './map/land';
import type { PlacementSurvey } from './placement';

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
  own: boolean;
  /** Of its owner, as 0xRRGGBB. */
  colour: number;
  underConstruction: boolean;
  /** Of its construction and of repairs, if any (game time, ms). The start of one that waits is in the future. */
  construction: Period;
  repair: Period | null;
  /** From 0 to 1. Less than 1 shows a health bar. */
  health: number;
  /** How far an active capital supports armies, in tiles. Shown while it is selected. */
  radius: number | null;
  /** How far its units attack, in tiles. Shown while the building is selected. */
  defensiveRadius: number | null;
  /** How far its other abilities reach, in tiles. Shown while the building is selected. */
  reach: number | null;
  /** When its storage is full and production stops (game time, ms); own producers only. */
  fullAt: number | null;
  /** What it is making at the moment, if the player can choose that; own buildings only. */
  makes: string | null;
}

/** A way that goods take between two of the player's own buildings. */
export interface MapLink {
  /** To the store of a building, from the store of a building, or by a convoy schedule. */
  kind: 'deliver' | 'draw' | 'schedule';
  from: TileCoordinate;
  to: TileCoordinate;
  /** The player did not choose it: a warehouse collects or supplies what is around it. */
  automatic: boolean;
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

/** A place on the map that an order is for, and what of other players is there. */
export interface MapTarget extends MapPoint {
  armyId?: string;
  convoyId?: string;
  battleId?: string;
}

/**
 * How the player pointed at a target. A mouse shows what a click will do before
 * it happens, so `click` gives the order. A finger does not, so after `touch`
 * the order waits for a confirmation, and so it does after dragging an army.
 */
export type Pointing = 'click' | 'touch' | 'drag';

/** What the next click on the map is for. Null for selecting things. */
export type MapMode =
  | {
      kind: 'order';
      armyId: string;
      /** Chosen, but not confirmed yet. */
      target: MapTarget | null;
    }
  | {
      kind: 'place';
      buildingType: string;
      /** Where the building can stand, as far as the map is known. */
      survey: PlacementSurvey;
      /** The deposits it could work; they are shown whatever the overlay setting is. */
      resources: readonly string[];
      /** How far it will reach, in tiles. */
      reach: number | null;
      tile: TileCoordinate | null;
    }
  | {
      kind: 'link';
      link: 'deliver' | 'draw';
      /** The building that a store is chosen for. */
      from: TileCoordinate;
      /** How far away the store can be, in tiles. */
      range: number;
      /** Those that can be chosen. */
      stores: readonly TileCoordinate[];
    }
  | null;

/** How much of the map is covered on each side, in screen pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface BridgeEvents {
  /** Phaser -> React */
  'tile.hovered': TileCoordinate | null;
  'tile.selected': TileCoordinate | null;
  'army.selected': string;
  'convoy.selected': string;
  /** A battle in progress, or the grave of one that is over. */
  'battle.selected': string;
  /** While giving an order: what the pointer is on. */
  'order.aimed': MapTarget | null;
  /** The player chose a target for an army, in order mode, by right-click or by dragging it. */
  'order.targeted': { armyId: string; target: MapTarget; how: Pointing };
  /** While placing a building: the player chose a tile. */
  'place.chosen': TileCoordinate;
  /** While choosing a store for a building: the player chose a tile. */
  'link.chosen': TileCoordinate;
  'camera.zoomed': number;
  /** React -> Phaser */
  /** The detail view: deposits, the ways that goods take, and what is being made. */
  'view.showDetails': boolean;
  'view.links': readonly MapLink[];
  'view.buildings': readonly MapBuilding[];
  /** Whose land is whose, in the whole world. */
  'view.land': Land;
  /** Buildings of others, for looking from far away. */
  'view.settlements': readonly Clustered[];
  'view.clock': GameClock;
  'view.armies': readonly MapArmy[];
  'view.convoys': readonly MapConvoy[];
  'view.battles': readonly MapBattle[];
  'view.graves': readonly MapGrave[];
  'view.mode': MapMode;
  /** What panels cover, so that things are centred in what is left. */
  'view.insets': Insets;
  /** Moves to a tile, and at least this close. */
  'view.focus': { tile: TileCoordinate; minZoom: number };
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
  'view.showDetails',
  'view.links',
  'view.buildings',
  'view.land',
  'view.settlements',
  'view.clock',
  'view.armies',
  'view.convoys',
  'view.battles',
  'view.graves',
  'view.mode',
  'view.insets',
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
