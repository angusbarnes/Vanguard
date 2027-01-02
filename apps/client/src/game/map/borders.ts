import { CHUNK_SIZE } from '@vanguard/shared';
import type { Land, LandZone } from './land';

/**
 * Turns land, which is made of tiles, into borders, which are smooth lines
 * (spec 17.2).
 *
 * Every zone is worked out by itself, so a change far away costs nothing. The
 * lines of neighbouring zones still meet exactly, because each point depends only on
 * the few tiles around it, whichever zone asks.
 */

/** A point of a border, in tiles, and the direction towards the land inside it. */
export interface BorderPoint {
  x: number;
  y: number;
  /** Of length 1. */
  nx: number;
  ny: number;
}

/** Part of the border of one player: from edge to edge of a zone, or all around. */
export interface BorderLine {
  /** Number of the owner: see `Land.owners`. */
  owner: number;
  points: readonly BorderPoint[];
}

/** An edge between two tiles, walked with the land on the right. */
interface Edge {
  /** The corner of the tiles where it starts. */
  x: number;
  y: number;
  direction: Direction;
}
/** East, south, west, north. */
type Direction = 0 | 1 | 2 | 3;

const AHEAD = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
/** From the start of an edge to the tile on its right, by direction. That on its left is the one before. */
const INSIDE = [
  [0, 0],
  [-1, 0],
  [-1, -1],
  [0, -1],
] as const;

const turn = (d: Direction, by: number) => ((d + by + 4) % 4) as Direction;

/** How strongly the corners around each one pull at it. This is what rounds the steps of the tiles. */
const WEIGHTS = [1, 4, 6, 4, 1].map((w) => w / 16);
const PULL = 2;
/** Corners that have to be known beyond both ends of a line. */
const OVERLAP = PULL + 1;
/** Tiles around a zone that its lines depend on. */
const MARGIN = OVERLAP + 1;
const SIDE = CHUNK_SIZE + 2 * MARGIN;
/** Points for each edge of a tile. */
const POINTS = 2;

/** All borders in a zone. Each belongs to the zone of the tile inside it. */
export function bordersOf(land: Land, zone: LandZone): BorderLine[] {
  const left = zone.x * CHUNK_SIZE;
  const top = zone.y * CHUNK_SIZE;
  // A copy of the surroundings, since each tile is looked at many times.
  const tiles = new Uint16Array(SIDE * SIDE);
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      tiles[y * SIDE + x] = land.numberAt(left + x - MARGIN, top + y - MARGIN);
    }
  }
  const at = (x: number, y: number) => tiles[(y - top + MARGIN) * SIDE + x - left + MARGIN] ?? 0;
  const inside = ({ x, y, direction: d }: Edge) => at(x + INSIDE[d][0], y + INSIDE[d][1]);
  const isBorder = (owner: number, e: Edge) => {
    const [dx, dy] = INSIDE[turn(e.direction, -1)];
    return inside(e) === owner && at(e.x + dx, e.y + dy) !== owner;
  };
  const next = (owner: number, { x, y, direction: d }: Edge): Edge => {
    const end = { x: x + AHEAD[d][0], y: y + AHEAD[d][1] };
    // To the right first: tiles that only touch at a corner have borders of their own.
    for (const by of [1, 0]) {
      const edge: Edge = { ...end, direction: turn(d, by) };
      if (isBorder(owner, edge)) return edge;
    }
    return { ...end, direction: turn(d, -1) };
  };
  const previous = (owner: number, { x, y, direction }: Edge): Edge => {
    const from = (by: number): Edge => {
      const d = turn(direction, by);
      return { x: x - AHEAD[d][0], y: y - AHEAD[d][1], direction: d };
    };
    for (const by of [-1, 0]) if (isBorder(owner, from(by))) return from(by);
    return from(1);
  };
  const isHere = ({ x, y, direction: d }: Edge) => {
    const tx = x + INSIDE[d][0] - left;
    const ty = y + INSIDE[d][1] - top;
    return tx >= 0 && ty >= 0 && tx < CHUNK_SIZE && ty < CHUNK_SIZE;
  };
  /** Corners go from 0 to the size of a zone. */
  const keyOf = ({ x, y, direction }: Edge) =>
    ((y - top) * (CHUNK_SIZE + 1) + x - left) * 4 + direction;

  const lines: BorderLine[] = [];
  const done = new Set<number>();
  const follow = (start: Edge) => {
    const owner = inside(start);
    // Back to where it enters the zone, or once around.
    let first = start;
    for (let e = previous(owner, start); isHere(e); e = previous(owner, e)) {
      first = e;
      if (keyOf(e) === keyOf(start)) break;
    }
    const edges: Edge[] = [];
    for (let e = first; isHere(e) && !done.has(keyOf(e)); e = next(owner, e)) {
      done.add(keyOf(e));
      edges.push(e);
    }
    const corners = [...edges];
    for (let i = 0; i < OVERLAP; i++) {
      corners.unshift(previous(owner, corners[0]!));
      corners.push(next(owner, corners[corners.length - 1]!));
    }
    lines.push({ owner, points: smooth(corners) });
  };
  for (let y = 0; y < CHUNK_SIZE; y++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      const owner = at(left + x, top + y);
      if (owner === 0) continue;
      for (const direction of [0, 1, 2, 3] as const) {
        const [dx, dy] = INSIDE[direction];
        const edge = { x: left + x - dx, y: top + y - dy, direction };
        if (isBorder(owner, edge) && !done.has(keyOf(edge))) follow(edge);
      }
    }
  }
  return lines;
}

/** A curve along the corners, except for the `OVERLAP` at both ends. */
function smooth(corners: readonly { x: number; y: number }[]): BorderPoint[] {
  const pulled = corners.slice(PULL, -PULL).map((_, i) => {
    let x = 0;
    let y = 0;
    WEIGHTS.forEach((w, j) => {
      x += w * corners[i + j]!.x;
      y += w * corners[i + j]!.y;
    });
    return { x, y };
  });
  const points: BorderPoint[] = [];
  // From half way before each corner to half way after it: a quadratic curve that bends towards it.
  for (let i = 1; i < pulled.length - 1; i++) {
    const [a, b, c] = [pulled[i - 1]!, pulled[i]!, pulled[i + 1]!];
    const isLast = i === pulled.length - 2;
    for (let n = 0; n < (isLast ? POINTS + 1 : POINTS); n++) {
      const t = n / POINTS;
      const [wa, wb, wc] = [(1 - t) ** 2 / 2, (1 + 2 * t - 2 * t * t) / 2, t ** 2 / 2];
      const tx = (1 - t) * (b.x - a.x) + t * (c.x - b.x);
      const ty = (1 - t) * (b.y - a.y) + t * (c.y - b.y);
      const length = Math.hypot(tx, ty) || 1;
      points.push({
        x: wa * a.x + wb * b.x + wc * c.x,
        y: wa * a.y + wb * b.y + wc * c.y,
        nx: -ty / length,
        ny: tx / length,
      });
    }
  }
  return points;
}

/** Leaves out points, as long as the line stays within `tolerance` tiles of where it was. */
export function simplify(points: readonly BorderPoint[], tolerance: number): BorderPoint[] {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const parts: [number, number][] = [[0, points.length - 1]];
  for (let part = parts.pop(); part; part = parts.pop()) {
    const [from, to] = part;
    const a = points[from]!;
    const b = points[to]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    let furthest = tolerance;
    let split = -1;
    for (let i = from + 1; i < to; i++) {
      const p = points[i]!;
      const distance =
        length < 1e-6
          ? Math.hypot(p.x - a.x, p.y - a.y)
          : Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / length;
      if (distance <= furthest) continue;
      furthest = distance;
      split = i;
    }
    if (split < 0) continue;
    keep[split] = 1;
    parts.push([from, split], [split, to]);
  }
  return points.filter((_, i) => keep[i]);
}
