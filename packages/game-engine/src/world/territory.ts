import { CHUNK_SIZE } from '@vanguard/shared';
import type { TilePosition } from '../buildings/range';

/**
 * Whose land is whose (spec 6.4).
 *
 * Capitals and outposts hold the land around them. Their reach spreads from
 * tile to tile and is used up faster by rough ground, so borders follow the
 * terrain. Where the reach of several players overlaps, whoever was there first
 * keeps the land. An outpost holds land only while a chain of its owner's
 * outposts, each within reach of the one before, leads back to a capital.
 */

/** The ground of a world, as far as holding land goes. */
export interface Ground {
  width: number;
  height: number;
  /** How much reach it takes to cross a tile, 1 or more. Asked only for tiles of the map. */
  costAt: (x: number, y: number) => number;
}

/** A building that holds land. */
export interface LandSource extends TilePosition {
  id: string;
  ownerId: string;
  /** In tiles of open ground. */
  reach: number;
  /** Holds land by itself. Any other needs a connection to one that does. */
  independent: boolean;
  /** Game time from which it has stood. The older one keeps what several could hold. */
  since: number;
}

/** The land within reach of a place: a box of the map, and which tiles of it. */
export interface LandPatch {
  x: number;
  y: number;
  width: number;
  height: number;
  /** One entry per tile of the box, row by row: 1 if it is within reach. */
  covers: Uint8Array;
}

/**
 * Steps straight, diagonally, and like a knight in chess. With straight and
 * diagonal ones alone, the land on open ground would be an octagon.
 */
const STEPS = [-2, -1, 0, 1, 2].flatMap((dy) =>
  [-2, -1, 0, 1, 2]
    .filter((dx) => [1, 2, 5].includes(dx * dx + dy * dy))
    .map((dx) => ({ dx, dy, length: Math.hypot(dx, dy) })),
);

/** Everything that can be reached from a tile. It depends on nothing but the ground. */
export function landInReach(ground: Ground, at: TilePosition, reach: number): LandPatch {
  // No tile costs less than 1, so nothing outside this box can be reached.
  const range = Math.floor(reach);
  const x = Math.max(0, at.x - range);
  const y = Math.max(0, at.y - range);
  const width = Math.min(ground.width, at.x + range + 1) - x;
  const height = Math.min(ground.height, at.y + range + 1) - y;
  const costs = new Float64Array(width * height);
  for (let i = 0; i < costs.length; i++) {
    costs[i] = ground.costAt(x + (i % width), y + Math.floor(i / width));
  }

  const used = new Float64Array(width * height).fill(Infinity);
  const start = (at.y - y) * width + at.x - x;
  used[start] = 0;
  // Tiles whose neighbours have to be looked at (again), because there is a shorter way to them.
  const queue = [start];
  const waiting = new Uint8Array(width * height);
  for (let next = 0; next < queue.length; next++) {
    const from = queue[next]!;
    waiting[from] = 0;
    const fx = from % width;
    const fy = (from - fx) / width;
    for (const { dx, dy, length } of STEPS) {
      const tx = fx + dx;
      const ty = fy + dy;
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
      const to = ty * width + tx;
      const ends = costs[from]! + costs[to]!;
      let cost: number;
      if (dx === 0 || dy === 0) {
        cost = ends / 2;
      } else if (dx * dx === dy * dy) {
        // Between two tiles that touch this way. So a river one tile wide has no gaps.
        cost = ends / 4 + Math.min(costs[from + dx]!, costs[from + dy * width]!) / 2;
      } else {
        // A quarter of the way each in both ends and the two tiles between them.
        const mx = Math.trunc(dx / 2);
        const my = Math.trunc(dy / 2);
        cost = (ends + costs[from + my * width + mx]! + costs[to - my * width - mx]!) / 4;
      }
      const total = used[from]! + length * cost;
      if (total > reach || total >= used[to]!) continue;
      used[to] = total;
      if (!waiting[to]) {
        waiting[to] = 1;
        queue.push(to);
      }
    }
  }
  return { x, y, width, height, covers: Uint8Array.from(used, (u) => (u <= reach ? 1 : 0)) };
}

export const isInPatch = (patch: LandPatch, { x, y }: TilePosition): boolean =>
  x >= patch.x &&
  y >= patch.y &&
  x < patch.x + patch.width &&
  y < patch.y + patch.height &&
  patch.covers[(y - patch.y) * patch.width + x - patch.x] === 1;

/** What the land in a zone is like, for sending it. */
export interface LandZone {
  /** In zones, not in tiles. */
  x: number;
  y: number;
  /** One entry per tile, row by row: 0 for nobody, otherwise see `Territory.owners`. */
  land: Uint16Array;
}

interface Holding {
  source: LandSource;
  patch: LandPatch;
}

const ZONE_TILES = CHUNK_SIZE * CHUNK_SIZE;

const isSame = (a: LandSource, b: LandSource): boolean =>
  a.ownerId === b.ownerId &&
  a.x === b.x &&
  a.y === b.y &&
  a.reach === b.reach &&
  a.independent === b.independent &&
  a.since === b.since;

const youngestFirst = (a: Holding, b: Holding): number =>
  b.source.since - a.source.since || (a.source.id < b.source.id ? 1 : -1);

/**
 * The land of a whole world, kept up to date.
 *
 * It is divided into zones, the chunks of the map. The reach of a building never
 * changes, so it is worked out once. After a change, only the zones that the
 * changed buildings reach are put together again, and only those that turn out
 * different count as changed. So a change costs the same however large the world
 * is, and zones where nobody has land take no memory.
 */
export class Territory {
  /** Players by their number in the zones, less one. */
  readonly owners: string[] = [];
  private readonly columns: number;
  private sources: ReadonlyMap<string, LandSource> = new Map();
  private patches = new Map<string, Holding>();
  private holdings: ReadonlyMap<string, Holding> = new Map();
  /** The holdings that reach into a zone, by their id. */
  private readonly reaching = new Map<number, Map<string, Holding>>();
  private readonly zones = new Map<number, Uint16Array>();
  private readonly changedAt = new Map<number, number>();
  private current = 0;

  constructor(private readonly ground: Ground) {
    this.columns = Math.ceil(ground.width / CHUNK_SIZE);
  }

  /** Goes up whenever any land changes hands. */
  get version(): number {
    return this.current;
  }

  /** Takes all buildings that could hold land now. Cheap if they are the same as before. */
  update(sources: readonly LandSource[]): void {
    const before = this.sources;
    if (
      sources.length === before.size &&
      sources.every((s) => {
        const known = before.get(s.id);
        return known !== undefined && isSame(known, s);
      })
    ) {
      return;
    }
    this.sources = new Map(sources.map((s) => [s.id, s]));
    const holdings = this.connected(sources);
    for (const id of this.patches.keys()) if (!this.sources.has(id)) this.patches.delete(id);

    const touched = new Set<number>();
    const replace = (old: Holding | undefined, now: Holding | undefined) => {
      if (old && now && isSame(old.source, now.source)) return;
      for (const zone of old ? this.zonesOf(old.patch) : []) {
        this.reaching.get(zone)?.delete(old!.source.id);
        touched.add(zone);
      }
      for (const zone of now ? this.zonesOf(now.patch) : []) {
        const there = this.reaching.get(zone) ?? new Map<string, Holding>();
        this.reaching.set(zone, there.set(now!.source.id, now!));
        touched.add(zone);
      }
    };
    for (const [id, old] of this.holdings) replace(old, holdings.get(id));
    for (const [id, now] of holdings) if (!this.holdings.has(id)) replace(undefined, now);
    this.holdings = holdings;

    const changed = [...touched].filter((zone) => this.repaint(zone));
    if (changed.length === 0) return;
    this.current++;
    for (const zone of changed) this.changedAt.set(zone, this.current);
  }

  /** Whose land a tile is; null if nobody's. */
  ownerAt({ x, y }: TilePosition): string | null {
    const zone = this.zones.get(this.zoneAt(x, y));
    const owner = zone?.[(y % CHUNK_SIZE) * CHUNK_SIZE + (x % CHUNK_SIZE)];
    return owner ? this.owners[owner - 1]! : null;
  }

  /** The zones that have changed after a version, empty ones included. After 0, every zone with land. */
  changedSince(version: number): LandZone[] {
    if (version === this.current) return [];
    return [...this.changedAt]
      .filter(([zone, at]) => at > version && (version > 0 || this.zones.has(zone)))
      .map(([zone]) => ({
        x: zone % this.columns,
        y: Math.floor(zone / this.columns),
        land: this.zones.get(zone) ?? new Uint16Array(ZONE_TILES),
      }));
  }

  private zoneAt(x: number, y: number): number {
    return Math.floor(y / CHUNK_SIZE) * this.columns + Math.floor(x / CHUNK_SIZE);
  }

  private zonesOf({ x, y, width, height }: LandPatch): number[] {
    const zones: number[] = [];
    const last = this.zoneAt(x + width - 1, y);
    for (let first = this.zoneAt(x, y), row = 0; ; row++) {
      const top = Math.floor(y / CHUNK_SIZE) + row;
      if (top * CHUNK_SIZE >= y + height) return zones;
      for (let zone = first; zone <= last; zone++) zones.push(zone + row * this.columns);
    }
  }

  private holdingOf(source: LandSource): Holding {
    const known = this.patches.get(source.id);
    const { x, y, reach } = source;
    const isKnown = known?.source.x === x && known.source.y === y && known.source.reach === reach;
    const patch = isKnown ? known.patch : landInReach(this.ground, source, reach);
    const holding = { source, patch };
    this.patches.set(source.id, holding);
    return holding;
  }

  /** Those that stand by themselves, and all that are connected to them. */
  private connected(sources: readonly LandSource[]): Map<string, Holding> {
    const key = (ownerId: string, zone: number) => `${zone} ${ownerId}`;
    /** Those that are not connected yet, by the zone they stand in. */
    const loose = new Map<string, LandSource[]>();
    const found = new Map<string, Holding>();
    const next: LandSource[] = [];
    for (const s of sources) {
      if (s.independent) {
        next.push(s);
        continue;
      }
      const k = key(s.ownerId, this.zoneAt(s.x, s.y));
      const there = loose.get(k);
      if (there) there.push(s);
      else loose.set(k, [s]);
    }
    for (let source = next.pop(); source; source = next.pop()) {
      const holding = this.holdingOf(source);
      found.set(source.id, holding);
      for (const zone of this.zonesOf(holding.patch)) {
        const k = key(source.ownerId, zone);
        const there = loose.get(k);
        if (!there) continue;
        next.push(...there.filter((s) => isInPatch(holding.patch, s)));
        const rest = there.filter((s) => !isInPatch(holding.patch, s));
        if (rest.length > 0) loose.set(k, rest);
        else loose.delete(k);
      }
    }
    return found;
  }

  /** Puts a zone together again. Returns whether it is different. */
  private repaint(zone: number): boolean {
    const land = new Uint16Array(ZONE_TILES);
    const left = (zone % this.columns) * CHUNK_SIZE;
    const top = Math.floor(zone / this.columns) * CHUNK_SIZE;
    const reaching = this.reaching.get(zone);
    if (reaching?.size === 0) this.reaching.delete(zone);
    // The oldest comes last, over all others.
    for (const { source, patch } of [...(reaching?.values() ?? [])].sort(youngestFirst)) {
      const owner = this.numberOf(source.ownerId);
      const right = Math.min(left + CHUNK_SIZE, patch.x + patch.width);
      const bottom = Math.min(top + CHUNK_SIZE, patch.y + patch.height);
      for (let y = Math.max(top, patch.y); y < bottom; y++) {
        for (let x = Math.max(left, patch.x); x < right; x++) {
          if (patch.covers[(y - patch.y) * patch.width + x - patch.x]) {
            land[(y - top) * CHUNK_SIZE + x - left] = owner;
          }
        }
      }
    }
    const before = this.zones.get(zone);
    const isEmpty = land.every((owner) => owner === 0);
    if (before ? land.every((owner, i) => owner === before[i]) : isEmpty) return false;
    if (isEmpty) this.zones.delete(zone);
    else this.zones.set(zone, land);
    return true;
  }

  private numberOf(ownerId: string): number {
    const known = this.owners.indexOf(ownerId);
    return known >= 0 ? known + 1 : this.owners.push(ownerId);
  }
}

/** Writes values as how many of each follow one another: 5, 0, 3, 2 is five times 0 and three times 2. */
export function toRuns(values: ArrayLike<number>): number[] {
  const runs: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i > 0 && values[i] === values[i - 1]) runs[runs.length - 2]!++;
    else runs.push(1, values[i]!);
  }
  return runs;
}

export function fromRuns(runs: readonly number[], length: number): Uint16Array {
  const values = new Uint16Array(length);
  for (let i = 0, at = 0; i < runs.length; i += 2) {
    values.fill(runs[i + 1]!, at, at + runs[i]!);
    at += runs[i]!;
  }
  return values;
}
