import { toRuns } from '@vanguard/game-engine';
import { CHUNK_SIZE, type TerritoryUpdate } from '@vanguard/shared';
import { describe, expect, it } from 'vitest';
import { bordersOf, simplify } from './borders';
import { Land } from './land';

const alice = { id: 'a', name: 'Alice', colour: 1 };
const bob = { id: 'b', name: 'Bob', colour: 2 };

/** Land of Alice (1) and Bob (2) in the first zones of a row. */
function update(
  ownerAt: (x: number, y: number) => number,
  zones = [0, 1],
  all = true,
): TerritoryUpdate {
  return {
    all,
    owners: [alice, bob],
    zones: zones.map((zx) => ({
      x: zx,
      y: 0,
      runs: toRuns(
        Array.from({ length: CHUNK_SIZE ** 2 }, (_, i) =>
          ownerAt(zx * CHUNK_SIZE + (i % CHUNK_SIZE), Math.floor(i / CHUNK_SIZE)),
        ),
      ),
    })),
  };
}
const disc = (cx: number, cy: number, r: number) => (x: number, y: number) =>
  Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r ? 1 : 0;
const linesOf = (land: Land) => [...land.zones.values()].map((z) => bordersOf(land, z));

describe('land', () => {
  it('keeps the zones that do not change, and forgets those that nobody has', () => {
    const before = Land.NONE.with(update(() => 1));
    const after = before.with(update(() => 0, [1], false));
    expect(after.zones.get('0,0')).toBe(before.zones.get('0,0'));
    expect(after.ownerAt({ x: 3, y: 3 })).toEqual(alice);
    expect(after.ownerAt({ x: CHUNK_SIZE, y: 0 })).toBeNull();
    expect(after.ownerAt({ x: -1, y: 0 })).toBeNull();
  });

  it('knows players again whatever their number in an update', () => {
    const before = Land.NONE.with(update(() => 1, [0]));
    const after = before.with({ ...update(() => 1, [1], false), owners: [bob, alice] });
    expect(after.ownerAt({ x: 0, y: 0 })).toEqual(alice);
    expect(after.ownerAt({ x: CHUNK_SIZE, y: 0 })).toEqual(bob);
  });
});

describe('borders', () => {
  it('go once around, close to the edge of the tiles, with the land inside', () => {
    const land = Land.NONE.with(update(disc(16, 16, 7.5), [0]));
    const [lines] = linesOf(land);
    expect(lines).toHaveLength(1);
    const { points } = lines![0]!;
    expect(points[0]!.x).toBeCloseTo(points[points.length - 1]!.x);
    expect(points[0]!.y).toBeCloseTo(points[points.length - 1]!.y);
    for (const { x, y, nx, ny } of points) {
      expect(Math.abs(Math.hypot(x - 16, y - 16) - 7.5)).toBeLessThan(0.8);
      expect(nx * (16 - x) + ny * (16 - y)).toBeGreaterThan(0);
    }
  });

  it('meet exactly where zones touch', () => {
    const land = Land.NONE.with(update(disc(CHUNK_SIZE, 16, 7.5)));
    const [west, east] = linesOf(land);
    expect([west!.length, east!.length]).toEqual([1, 1]);
    const ends = (line: (typeof west & object)[number]) => [
      line.points[0]!,
      line.points[line.points.length - 1]!,
    ];
    const [a, b] = ends(west![0]!);
    const [c, d] = ends(east![0]!);
    for (const [p, q] of [
      [a!, d!],
      [b!, c!],
    ] as const) {
      for (const k of ['x', 'y', 'nx', 'ny'] as const) expect(p[k]).toBeCloseTo(q[k]);
    }
  });

  it('surround holes, and keep neighbours and tiles that touch at a corner apart', () => {
    const ring = Land.NONE.with(
      update((x, y) => (disc(16, 16, 9)(x, y) && !disc(16, 16, 4)(x, y) ? 1 : 0), [0]),
    );
    expect(linesOf(ring)[0]).toHaveLength(2);
    const halves = Land.NONE.with(update((x) => (x < 10 ? 1 : 2), [0]));
    expect(linesOf(halves)[0]!.map((l) => l.owner)).toEqual([1, 2]);
    const corner = Land.NONE.with(
      update((x, y) => ((x === 5 && y === 5) || (x === 6 && y === 6) ? 1 : 0), [0]),
    );
    expect(linesOf(corner)[0]).toHaveLength(2);
  });

  it('get by with fewer points from far away', () => {
    const land = Land.NONE.with(update(disc(16, 16, 12), [0]));
    const { points } = linesOf(land)[0]![0]!;
    const fewer = simplify(points, 0.5);
    expect(fewer.length).toBeLessThan(points.length / 4);
    expect(fewer.length).toBeGreaterThan(6);
    expect(fewer[0]).toBe(points[0]);
    expect(fewer[fewer.length - 1]).toBe(points[points.length - 1]);
  });
});
