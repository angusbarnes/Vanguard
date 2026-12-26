import type {
  Deposit,
  PositionedDeposit,
  WorldSummary,
  WorldTilesResponse,
} from '@vanguard/shared';

/**
 * Client-side, read-only view of the world snapshot received from the server.
 * Decodes the compact palette encoding once so rendering and UI lookups are
 * simple. The server remains the source of truth; this is display data.
 */
export class WorldMapData {
  readonly width: number;
  readonly height: number;
  private readonly terrain: string[];
  private readonly deposits = new Map<number, Deposit[]>();

  constructor(
    readonly summary: WorldSummary,
    snapshot: WorldTilesResponse,
  ) {
    const { bounds } = snapshot;
    if (
      bounds.x !== 0 ||
      bounds.y !== 0 ||
      bounds.width !== summary.width ||
      bounds.height !== summary.height
    ) {
      throw new Error('WorldMapData expects a full-world snapshot');
    }
    this.width = summary.width;
    this.height = summary.height;
    this.terrain = snapshot.terrain.map((i) => snapshot.terrainPalette[i] ?? '');
    for (const d of snapshot.deposits) {
      const key = this.index(d.x, d.y);
      const list = this.deposits.get(key) ?? [];
      list.push({ resourceId: d.resourceId, abundanceGradeId: d.abundanceGradeId });
      this.deposits.set(key, list);
    }
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  terrainAt(x: number, y: number): string | undefined {
    return this.inBounds(x, y) ? this.terrain[this.index(x, y)] : undefined;
  }

  depositsAt(x: number, y: number): readonly Deposit[] {
    return this.deposits.get(this.index(x, y)) ?? [];
  }

  /** Deposits on a tile and up to `range` tiles around it. */
  depositsNear(x: number, y: number, range: number): PositionedDeposit[] {
    const found: PositionedDeposit[] = [];
    for (let ty = y - range; ty <= y + range; ty++) {
      for (let tx = x - range; tx <= x + range; tx++) {
        if (!this.inBounds(tx, ty)) continue;
        for (const d of this.depositsAt(tx, ty)) found.push({ ...d, x: tx, y: ty });
      }
    }
    return found;
  }

  /** Every tile that has at least one deposit. */
  *tilesWithDeposits(): Generator<{ x: number; y: number; deposits: readonly Deposit[] }> {
    for (const [i, deposits] of this.deposits) {
      yield { x: i % this.width, y: Math.floor(i / this.width), deposits };
    }
  }

  private index(x: number, y: number): number {
    return y * this.width + x;
  }
}
