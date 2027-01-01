import type { MapPoint } from '@vanguard/game-engine';
import { CHUNK_SIZE } from '@vanguard/shared';

/** Chunks of a map (spec 6.7), each known by a number. */
export class ChunkGrid {
  readonly columns: number;
  readonly rows: number;

  constructor({ width, height }: { width: number; height: number }) {
    this.columns = Math.ceil(width / CHUNK_SIZE);
    this.rows = Math.ceil(height / CHUNK_SIZE);
  }

  /** Of a chunk; null outside the map. */
  key(cx: number, cy: number): number | null {
    return cx < this.columns && cy < this.rows ? cy * this.columns + cx : null;
  }

  /** The chunk of a place in tiles. The far edges of the map belong to the last ones. */
  at({ x, y }: MapPoint): number {
    const within = (n: number, count: number) =>
      Math.min(Math.max(Math.floor(n / CHUNK_SIZE), 0), count - 1);
    return within(y, this.rows) * this.columns + within(x, this.columns);
  }

  /** Every chunk on the straight way between two places. */
  along(from: MapPoint, to: MapPoint): Set<number> {
    /** How far along the way a border is crossed, from 0 to 1. */
    const crossings = (a: number, b: number): number[] => {
      const found: number[] = [];
      const last = Math.max(a, b) / CHUNK_SIZE;
      for (let i = Math.ceil(Math.min(a, b) / CHUNK_SIZE); i <= last; i++) {
        if (a !== b) found.push((i * CHUNK_SIZE - a) / (b - a));
      }
      return found;
    };
    const stops = [0, ...crossings(from.x, to.x), ...crossings(from.y, to.y), 1].sort(
      (a, b) => a - b,
    );
    const on = (t: number) => ({
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
    });
    const chunks = new Set([this.at(from), this.at(to)]);
    // Between two borders it stays in one chunk.
    for (let i = 1; i < stops.length; i++) chunks.add(this.at(on((stops[i - 1]! + stops[i]!) / 2)));
    return chunks;
  }
}
