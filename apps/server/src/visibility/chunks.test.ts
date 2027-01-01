import { CHUNK_SIZE } from '@vanguard/shared';
import { expect, it } from 'vitest';
import { ChunkGrid } from './chunks';

const grid = new ChunkGrid({ width: 4 * CHUNK_SIZE, height: 3 * CHUNK_SIZE - 1 });
const at = (cx: number, cy: number) => ({ x: (cx + 0.5) * CHUNK_SIZE, y: (cy + 0.5) * CHUNK_SIZE });
const sorted = (chunks: Iterable<number>) => [...chunks].sort((a, b) => a - b);

it('knows the chunks of a map', () => {
  expect([grid.columns, grid.rows]).toEqual([4, 3]);
  expect(grid.at(at(2, 1))).toBe(6);
  expect(grid.key(2, 1)).toBe(6);
  expect(grid.key(4, 0)).toBeNull();
  // The edge of the map is still on the map.
  expect(grid.at({ x: 4 * CHUNK_SIZE, y: 3 * CHUNK_SIZE - 1 })).toBe(11);
});

it('finds every chunk on a straight way, in both directions', () => {
  expect(sorted(grid.along(at(0, 1), at(3, 1)))).toEqual([4, 5, 6, 7]);
  expect(sorted(grid.along(at(1, 2), at(1, 0)))).toEqual([1, 5, 9]);
  expect(sorted(grid.along(at(1, 1), at(1, 1)))).toEqual([5]);
  for (const [from, to] of [
    [at(0, 0), { x: 3.1 * CHUNK_SIZE, y: 1.9 * CHUNK_SIZE }],
    [
      { x: 120, y: 3 },
      { x: 2, y: 90 },
    ],
  ] as const) {
    const passed = new Set<number>();
    for (let i = 0; i <= 10_000; i++) {
      const t = i / 10_000;
      passed.add(grid.at({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }));
    }
    expect(sorted(grid.along(from, to))).toEqual(sorted(passed));
    expect(sorted(grid.along(to, from))).toEqual(sorted(passed));
  }
});
