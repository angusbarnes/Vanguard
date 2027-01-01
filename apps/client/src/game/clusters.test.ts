import { describe, expect, it } from 'vitest';
import { clusterBuildings } from './clusters';

const at = (x: number, y: number, more: object = {}) => ({
  id: `${x},${y}`,
  x,
  y,
  ownerId: 'alice',
  own: true,
  colour: 1,
  name: null,
  count: 1,
  isCapital: false,
  damaged: false,
  ...more,
});
const counts = (buildings: ReturnType<typeof at>[], reach: number) =>
  clusterBuildings(buildings, reach)
    .map((c) => c.count)
    .sort();

describe('groups of buildings', () => {
  it('joins what is close together, also through others', () => {
    expect(counts([at(0, 0), at(3, 0), at(6, 0), at(20, 0)], 3)).toEqual([1, 3]);
  });

  it('joins more the further away they are seen from', () => {
    const buildings = [at(0, 0), at(8, 0), at(16, 0)];
    expect(counts(buildings, 4)).toEqual([1, 1, 1]);
    expect(counts(buildings, 9)).toEqual([3]);
  });

  it('keeps players apart', () => {
    expect(counts([at(0, 0), at(1, 0, { ownerId: 'bob' })], 5)).toEqual([1, 1]);
  });

  it('stands at the capital and has its name', () => {
    const [cluster] = clusterBuildings(
      [at(0, 0), at(4, 0, { isCapital: true, name: 'Rome' }), at(5, 1, { damaged: true })],
      5,
    );
    expect(cluster).toMatchObject({
      x: 4.5,
      y: 0.5,
      name: 'Rome',
      hasCapital: true,
      damaged: true,
    });
  });
});
