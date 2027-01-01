import {
  CHUNK_SIZE,
  MAX_CHUNKS_PER_REQUEST,
  type Deposit,
  type PositionedDeposit,
  type TileBounds,
  type WorldOverview,
  type WorldSummary,
  type WorldTilesResponse,
} from '@vanguard/shared';

export interface ChunkPosition {
  x: number;
  y: number;
}

/** A square of the map, decoded for drawing and look-ups. */
export interface Chunk extends ChunkPosition {
  bounds: TileBounds;
  /** Terrain ids, row by row. */
  terrain: readonly string[];
  /** By tile: see `tileKey`. */
  deposits: ReadonlyMap<number, readonly Deposit[]>;
}

/** How many chunks are kept although nobody looks at them any more. */
const KEPT_CHUNKS = 64;
const RETRY_MS = 3_000;

const NO_DEPOSITS: readonly Deposit[] = [];

/**
 * The client's read-only copy of the map (spec 17.7): an overview of everything in
 * low resolution, and the chunks that somebody needs in detail. Chunks arrive some time
 * after they are asked for, and the ones that were not needed for longest are
 * dropped. So a tile can be unknown, and whoever asks has to cope with it.
 */
export class WorldMapData {
  readonly width: number;
  readonly height: number;
  private readonly chunks = new Map<number, Chunk>();
  private readonly requested = new Set<number>();
  /** Keys of the chunks that are on screen, and of those that a panel shows. */
  private onScreen: readonly number[] = [];
  private far = false;
  /** Everything in the two below. */
  private needed: ReadonlySet<number> = new Set();
  private readonly pinned = new Map<object, readonly number[]>();
  private readonly listeners = new Set<() => void>();
  private readonly lookListeners = new Set<() => void>();
  private changes = 0;

  constructor(
    readonly summary: WorldSummary,
    readonly overview: WorldOverview,
    private readonly load: (
      at: readonly ChunkPosition[],
    ) => Promise<{ chunks: readonly WorldTilesResponse[] }>,
  ) {
    this.width = summary.width;
    this.height = summary.height;
  }

  /** Goes up whenever a chunk arrives or is dropped. */
  get version(): number {
    return this.changes;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Undefined outside the map, and where it is not known yet. */
  terrainAt(x: number, y: number): string | undefined {
    const chunk = this.chunkOf(x, y);
    if (!chunk) return undefined;
    return chunk.terrain[(y - chunk.bounds.y) * chunk.bounds.width + x - chunk.bounds.x];
  }

  depositsAt(x: number, y: number): readonly Deposit[] {
    return this.chunkOf(x, y)?.deposits.get(this.tileKey(x, y)) ?? NO_DEPOSITS;
  }

  /** Known deposits on a tile and up to `range` tiles around it. */
  depositsNear(x: number, y: number, range: number): PositionedDeposit[] {
    const found: PositionedDeposit[] = [];
    for (let ty = y - range; ty <= y + range; ty++) {
      for (let tx = x - range; tx <= x + range; tx++) {
        for (const d of this.depositsAt(tx, ty)) found.push({ ...d, x: tx, y: ty });
      }
    }
    return found;
  }

  /** Whether everything up to `range` tiles around a tile is known, as far as the map goes. */
  isKnown(x: number, y: number, range = 0): boolean {
    return this.keysIn({
      x: x - range,
      y: y - range,
      width: 2 * range + 1,
      height: 2 * range + 1,
    }).every((key) => this.chunks.has(key));
  }

  loadedChunks(): Iterable<Chunk> {
    return this.chunks.values();
  }

  /** What is on screen now, in tiles; null if it is too far away to show tiles. */
  look(area: TileBounds | null): void {
    this.far = area === null;
    this.onScreen = area ? this.keysIn(area) : [];
    this.update();
  }

  /** Keeps the surroundings of a tile until the returned function is called. */
  pin(x: number, y: number, range: number): () => void {
    const pin = {};
    this.pinned.set(
      pin,
      this.keysIn({ x: x - range, y: y - range, width: 2 * range + 1, height: 2 * range + 1 }),
    );
    this.update();
    return () => {
      this.pinned.delete(pin);
      this.update();
    };
  }

  /** What the server should tell about: these chunks, and settlements if `far`. */
  watched(): { chunks: ChunkPosition[]; far: boolean } {
    const chunks = [...this.needed].sort((a, b) => a - b).map((key) => this.positionOf(key));
    return { chunks, far: this.far };
  }

  /** Called whenever `watched` may be different. */
  onLook(listener: () => void): () => void {
    this.lookListeners.add(listener);
    return () => this.lookListeners.delete(listener);
  }

  private update(): void {
    const needed = new Set([...[...this.pinned.values()].flat(), ...this.onScreen]);
    this.needed = needed;
    this.lookListeners.forEach((listener) => listener());
    for (const key of needed) {
      const chunk = this.chunks.get(key);
      if (!chunk) continue;
      this.chunks.delete(key); // The map keeps the order: the last ones were needed last.
      this.chunks.set(key, chunk);
    }
    this.drop(needed.size + KEPT_CHUNKS);
    const missing = [...needed].filter((k) => !this.chunks.has(k) && !this.requested.has(k));
    for (let i = 0; i < missing.length; i += MAX_CHUNKS_PER_REQUEST) {
      void this.fetch(missing.slice(i, i + MAX_CHUNKS_PER_REQUEST));
    }
  }

  private async fetch(keys: readonly number[]): Promise<void> {
    keys.forEach((k) => this.requested.add(k));
    try {
      const { chunks } = await this.load(keys.map((k) => this.positionOf(k)));
      for (const snapshot of chunks) this.add(snapshot);
      this.changed();
      keys.forEach((k) => this.requested.delete(k));
    } catch (error) {
      console.warn(error);
      setTimeout(() => {
        keys.forEach((k) => this.requested.delete(k));
        this.update();
      }, RETRY_MS);
    }
  }

  private add({ bounds, terrainPalette, terrain, deposits }: WorldTilesResponse): void {
    const byTile = new Map<number, Deposit[]>();
    for (const { x, y, resourceId, abundanceGradeId } of deposits) {
      const key = this.tileKey(x, y);
      const here = byTile.get(key);
      if (here) here.push({ resourceId, abundanceGradeId });
      else byTile.set(key, [{ resourceId, abundanceGradeId }]);
    }
    const x = bounds.x / CHUNK_SIZE;
    const y = bounds.y / CHUNK_SIZE;
    this.chunks.set(this.chunkKey(x, y), {
      x,
      y,
      bounds,
      terrain: terrain.map((i) => terrainPalette[i] ?? ''),
      deposits: byTile,
    });
  }

  private drop(limit: number): void {
    let dropped = false;
    for (const key of this.chunks.keys()) {
      if (this.chunks.size <= limit) break;
      this.chunks.delete(key);
      dropped = true;
    }
    if (dropped) this.changed();
  }

  private changed(): void {
    this.changes++;
    this.listeners.forEach((listener) => listener());
  }

  private chunkOf(x: number, y: number): Chunk | undefined {
    if (!this.inBounds(x, y)) return undefined;
    return this.chunks.get(this.chunkKey(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE)));
  }

  private keysIn({ x, y, width, height }: TileBounds): number[] {
    const first = (n: number) => Math.max(0, Math.floor(n / CHUNK_SIZE));
    const last = (n: number, size: number) => Math.floor((Math.min(n, size) - 1) / CHUNK_SIZE);
    const keys: number[] = [];
    for (let cy = first(y); cy <= last(y + height, this.height); cy++) {
      for (let cx = first(x); cx <= last(x + width, this.width); cx++) {
        keys.push(this.chunkKey(cx, cy));
      }
    }
    return keys;
  }

  private get columns(): number {
    return Math.ceil(this.width / CHUNK_SIZE);
  }
  private chunkKey(cx: number, cy: number): number {
    return cy * this.columns + cx;
  }
  private positionOf(key: number): ChunkPosition {
    return { x: key % this.columns, y: Math.floor(key / this.columns) };
  }
  private tileKey(x: number, y: number): number {
    return y * this.width + x;
  }
}
