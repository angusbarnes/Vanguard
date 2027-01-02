import { fromRuns } from '@vanguard/game-engine';
import { CHUNK_SIZE, type TerritoryOwner, type TerritoryUpdate } from '@vanguard/shared';
import type { TileCoordinate } from '../bridge';

/** A square of the map with land in it. Never changed, only replaced. */
export interface LandZone {
  /** In chunks. */
  x: number;
  y: number;
  /** One entry per tile, row by row: 0 for nobody, otherwise see `Land.owners`. */
  tiles: Uint16Array;
}

export const zoneKey = (x: number, y: number) => `${x},${y}`;

/**
 * Whose land is whose, in the whole world, as the server told it (spec 6.4). An
 * update makes a new one, in which every zone that did not change is the same
 * object. So it is easy to tell what has to be drawn again.
 */
export class Land {
  static readonly NONE = new Land([], new Map());

  private constructor(
    /** By their number in the zones, less one. */
    readonly owners: readonly TerritoryOwner[],
    readonly zones: ReadonlyMap<string, LandZone>,
  ) {}

  with(update: TerritoryUpdate): Land {
    const owners = update.all ? [] : [...this.owners];
    const numbers = update.owners.map((owner) => {
      const known = owners.findIndex((o) => o.id === owner.id);
      return known >= 0 ? known + 1 : owners.push(owner);
    });
    const zones = new Map(update.all ? [] : this.zones);
    for (const { x, y, runs } of update.zones) {
      const tiles = fromRuns(runs, CHUNK_SIZE * CHUNK_SIZE).map((n) => numbers[n - 1] ?? 0);
      if (tiles.some((n) => n > 0)) zones.set(zoneKey(x, y), { x, y, tiles });
      else zones.delete(zoneKey(x, y));
    }
    return new Land(owners, zones);
  }

  /** The number of the owner of a tile; 0 for nobody, and outside the map. */
  numberAt(x: number, y: number): number {
    const zone = this.zones.get(zoneKey(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE)));
    return zone ? zone.tiles[(y - zone.y * CHUNK_SIZE) * CHUNK_SIZE + x - zone.x * CHUNK_SIZE]! : 0;
  }

  ownerAt({ x, y }: TileCoordinate): TerritoryOwner | null {
    return this.owners[this.numberAt(x, y) - 1] ?? null;
  }
}
