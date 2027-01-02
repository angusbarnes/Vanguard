/**
 * The way across the tiles of a map (spec 12.8): which can be entered, which are
 * joined, and the shortest path between two of them.
 *
 * This file imports nothing, so that a worker thread can load it as it is
 * (spec 12.8). Keep it that way.
 */

export interface TravelGrid {
  width: number;
  height: number;
  /** 1 where it can be travelled, row by row. */
  open: Uint8Array;
  /** Which tiles are joined: equal numbers, from 1. 0 where it cannot be travelled. */
  region: Int32Array;
}

export interface TileRoute {
  /** Where the way begins, the tiles at which it turns, and where it ends. */
  tiles: number[];
  /** False if there is no way: then it ends as close to the goal as one can get. */
  reaches: boolean;
}

/** A grid with its regions worked out, once for a map and a way of travelling. */
export function buildTravelGrid(
  width: number,
  height: number,
  isOpen: (x: number, y: number) => boolean,
): TravelGrid {
  const open = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) open[y * width + x] = isOpen(x, y) ? 1 : 0;
  }
  const grid = { width, height, open, region: new Int32Array(width * height) };
  const queue = new Int32Array(width * height);
  let regions = 0;
  for (let first = 0; first < open.length; first++) {
    if (!open[first] || grid.region[first]) continue;
    grid.region[first] = ++regions;
    queue[0] = first;
    for (let head = 0, tail = 1; head < tail; head++) {
      for (const next of besides(grid, queue[head]!)) {
        if (!open[next] || grid.region[next]) continue;
        grid.region[next] = regions;
        queue[tail++] = next;
      }
    }
  }
  return grid;
}

/** The tiles that share an edge with one. */
function besides({ width, height }: TravelGrid, tile: number): number[] {
  const x = tile % width;
  const y = (tile - x) / width;
  const found: number[] = [];
  if (x > 0) found.push(tile - 1);
  if (x < width - 1) found.push(tile + 1);
  if (y > 0) found.push(tile - width);
  if (y < height - 1) found.push(tile + width);
  return found;
}

/**
 * The regions that can be reached from a tile. One that cannot be travelled, with
 * a building on a mountain say, is left and entered across an edge.
 */
const regionsAt = (grid: TravelGrid, tile: number): Set<number> =>
  new Set(
    (grid.open[tile] ? [tile] : besides(grid, tile))
      .map((t) => grid.region[t]!)
      .filter((region) => region > 0),
  );

/** Whether there is a way between two tiles. Costs next to nothing. */
export function isJoined(grid: TravelGrid, from: number, to: number): boolean {
  if (from === to || besides(grid, from).includes(to)) return true;
  const there = regionsAt(grid, to);
  return [...regionsAt(grid, from)].some((region) => there.has(region));
}

/**
 * The way from one tile to another. The two ends can always be stood on, whatever
 * they are. Between two joined tiles it is the same way in both directions.
 */
export function searchTiles(grid: TravelGrid, from: number, to: number): TileRoute {
  const reaches = isJoined(grid, from, to);
  if (reaches && from > to) {
    return { tiles: searchTiles(grid, to, from).tiles.reverse(), reaches };
  }
  const goal = reaches ? to : closestReachable(grid, from, to);
  return { tiles: straighten(grid, shortestPath(grid, from, goal), from, goal), reaches };
}

/** Whether a tile is closed and has nothing open beside it, as in the middle of a lake. */
export const isEnclosed = (grid: TravelGrid, tile: number): boolean =>
  !grid.open[tile] && regionsAt(grid, tile).size === 0;

/** The open tile closest to one as the crow flies; null on a map with none. */
export function nearestOpen({ width, open }: TravelGrid, from: number): number | null {
  let best: number | null = null;
  let nearest = Infinity;
  for (let tile = 0; tile < open.length; tile++) {
    if (!open[tile]) continue;
    const d =
      ((tile % width) - (from % width)) ** 2 +
      (Math.floor(tile / width) - Math.floor(from / width)) ** 2;
    if (d < nearest) [best, nearest] = [tile, d];
  }
  return best;
}

/** Of the tiles that can be reached, the one closest to the goal as the crow flies. */
export function closestReachable(grid: TravelGrid, from: number, to: number): number {
  const { width } = grid;
  const regions = regionsAt(grid, from);
  const distance = (tile: number) =>
    ((tile % width) - (to % width)) ** 2 + (Math.floor(tile / width) - Math.floor(to / width)) ** 2;
  let best = from;
  let nearest = distance(from);
  for (let tile = 0; tile < grid.open.length; tile++) {
    if (!regions.has(grid.region[tile]!)) continue;
    const d = distance(tile);
    if (d < nearest) [best, nearest] = [tile, d];
  }
  return best;
}

const DIAGONAL = Math.SQRT2;
const STEPS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, DIAGONAL],
  [1, -1, DIAGONAL],
  [-1, 1, DIAGONAL],
  [-1, -1, DIAGONAL],
] as const;

/** A* over eight neighbours, never cutting a corner. The tiles of the path, in order. */
function shortestPath(grid: TravelGrid, from: number, to: number): number[] {
  if (from === to) return [from];
  const { width, height, open } = grid;
  const passable = (tile: number) => open[tile] === 1 || tile === from || tile === to;
  const [goalX, goalY] = [to % width, Math.floor(to / width)];
  const remaining = (x: number, y: number) => {
    const dx = Math.abs(x - goalX);
    const dy = Math.abs(y - goalY);
    return Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy);
  };
  const cost = new Float64Array(width * height).fill(Infinity);
  const parent = new Int32Array(width * height).fill(-1);
  const done = new Uint8Array(width * height);
  const frontier = new Heap();
  cost[from] = 0;
  frontier.push(from, 0);

  while (frontier.size > 0) {
    const tile = frontier.pop();
    if (tile === to) break;
    if (done[tile]) continue;
    done[tile] = 1;
    const x = tile % width;
    const y = (tile - x) / width;
    for (const [dx, dy, length] of STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (done[next] || !passable(next)) continue;
      // Diagonally only between two tiles that could be crossed themselves.
      if (dx && dy && !(open[tile + dx] && open[tile + dy * width])) continue;
      const total = cost[tile]! + length;
      if (total >= cost[next]!) continue;
      cost[next] = total;
      parent[next] = tile;
      frontier.push(next, total + remaining(nx, ny));
    }
  }

  const path = [to];
  for (let tile = to; tile !== from;) {
    tile = parent[tile]!;
    if (tile < 0) return [from];
    path.push(tile);
  }
  return path.reverse();
}

/** Leaves out every tile that can be passed by going straight (string pulling). */
function straighten(grid: TravelGrid, path: number[], from: number, to: number): number[] {
  const { width } = grid;
  const centre = (tile: number) => ({
    x: (tile % width) + 0.5,
    y: Math.floor(tile / width) + 0.5,
  });
  const kept = [path[0]!];
  for (let i = 2; i < path.length; i++) {
    const anchor = kept[kept.length - 1]!;
    if (!isClear(grid, centre(anchor), centre(path[i]!), from, to)) kept.push(path[i - 1]!);
  }
  if (path.length > 1) kept.push(path[path.length - 1]!);
  return kept;
}

/**
 * Whether the straight line between two points only crosses tiles that can be
 * travelled, or the two ends. Through a corner, both tiles beside it must be.
 */
export function isClear(
  { width, open }: TravelGrid,
  a: { x: number; y: number },
  b: { x: number; y: number },
  from: number,
  to: number,
): boolean {
  const passable = (x: number, y: number) => {
    const tile = y * width + x;
    return open[tile] === 1 || tile === from || tile === to;
  };
  let x = Math.floor(a.x);
  let y = Math.floor(a.y);
  const stepX = Math.sign(b.x - a.x);
  const stepY = Math.sign(b.y - a.y);
  let acrossX = Math.abs(Math.floor(b.x) - x);
  let acrossY = Math.abs(Math.floor(b.y) - y);
  // How far along the line, from 0 to 1, the next border in each direction is.
  const deltaX = stepX === 0 ? Infinity : 1 / Math.abs(b.x - a.x);
  const deltaY = stepY === 0 ? Infinity : 1 / Math.abs(b.y - a.y);
  let nextX = stepX === 0 ? Infinity : (stepX > 0 ? x + 1 - a.x : a.x - x) * deltaX;
  let nextY = stepY === 0 ? Infinity : (stepY > 0 ? y + 1 - a.y : a.y - y) * deltaY;

  while (acrossX > 0 || acrossY > 0) {
    const corner = acrossX > 0 && acrossY > 0 && Math.abs(nextX - nextY) < 1e-9;
    if (corner && !(passable(x + stepX, y) && passable(x, y + stepY))) return false;
    const goX = corner || acrossY === 0 || (acrossX > 0 && nextX < nextY);
    const goY = corner || !goX;
    if (goX) {
      x += stepX;
      nextX += deltaX;
      acrossX--;
    }
    if (goY) {
      y += stepY;
      nextY += deltaY;
      acrossY--;
    }
    if (!passable(x, y)) return false;
  }
  return true;
}

/** The tiles still to look at, the most promising first. */
class Heap {
  private readonly items: number[] = [];
  private readonly ranks: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, rank: number): void {
    let i = this.items.length;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!this.before(rank, item, this.ranks[up]!, this.items[up]!)) break;
      this.items[i] = this.items[up]!;
      this.ranks[i] = this.ranks[up]!;
      i = up;
    }
    this.items[i] = item;
    this.ranks[i] = rank;
  }

  pop(): number {
    const first = this.items[0]!;
    const item = this.items.pop()!;
    const rank = this.ranks.pop()!;
    const size = this.items.length;
    if (size === 0) return first;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= size) break;
      const other = child + 1;
      if (
        other < size &&
        this.before(this.ranks[other]!, this.items[other]!, this.ranks[child]!, this.items[child]!)
      ) {
        child = other;
      }
      if (!this.before(this.ranks[child]!, this.items[child]!, rank, item)) break;
      this.items[i] = this.items[child]!;
      this.ranks[i] = this.ranks[child]!;
      i = child;
    }
    this.items[i] = item;
    this.ranks[i] = rank;
    return first;
  }

  /** Ties go to the lower tile, so that the same search always finds the same way. */
  private before(rank: number, item: number, otherRank: number, other: number): boolean {
    return rank < otherRank || (rank === otherRank && item < other);
  }
}
