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

export interface BridgeEvents {
  /** Phaser -> React */
  'tile.hovered': TileCoordinate | null;
  'tile.selected': TileCoordinate | null;
  'camera.zoomed': number;
  /** React -> Phaser */
  'view.showResources': boolean;
  'view.zoomStep': 1 | -1;
  'view.reset': undefined;
  'view.select': TileCoordinate | null;
}

type Listener<T> = (payload: T) => void;

export class GameBridge {
  private listeners = new Map<keyof BridgeEvents, Set<Listener<never>>>();

  on<K extends keyof BridgeEvents>(event: K, listener: Listener<BridgeEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => set.delete(listener as Listener<never>);
  }

  emit<K extends keyof BridgeEvents>(event: K, payload: BridgeEvents[K]): void {
    this.listeners
      .get(event)
      ?.forEach((listener) => (listener as Listener<BridgeEvents[K]>)(payload));
  }

  clear(): void {
    this.listeners.clear();
  }
}
