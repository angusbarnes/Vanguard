import { expect, it } from 'vitest';
import type { MapPoint } from '../military/movement';
import { routeLength, Router } from './router';
import { buildTravelGrid, isClear, searchTiles } from './tile-search';

/** Ways over land (spec 12.8). */

/** A map drawn with `#` for what cannot be crossed. */
const gridOf = (...rows: string[]) =>
  buildTravelGrid(rows[0]!.length, rows.length, (x, y) => rows[y]![x] !== '#');
const routerFor = (...rows: string[]) => new Router(gridOf(...rows));
const centre = (x: number, y: number): MapPoint => ({ x: x + 0.5, y: y + 0.5 });

/** Every stretch of a route keeps to open ground. */
function expectClear(router: Router, points: MapPoint[]) {
  const [from, to] = [router.tileAt(points[0]!), router.tileAt(points[points.length - 1]!)];
  for (let i = 1; i < points.length; i++) {
    expect(isClear(router.grid, points[i - 1]!, points[i]!, from, to)).toBe(true);
  }
}

it('goes straight where nothing is in the way', () => {
  const router = routerFor('........', '........', '........', '........');
  expect(router.find(centre(0, 0), centre(7, 3))).toEqual({
    points: [centre(0, 0), centre(7, 3)],
    reaches: true,
  });
});

it('goes round what is in the way', () => {
  const router = routerFor('.....', '.###.', '.....');
  const route = router.find(centre(2, 0), centre(2, 2));
  expect(route.reaches).toBe(true);
  expect(routeLength(route)).toBeGreaterThan(2);
  expectClear(router, route.points);
});

it('does not slip between two blocked tiles that touch at a corner', () => {
  const router = routerFor('.#', '#.');
  expect(router.find(centre(0, 0), centre(1, 1))).toEqual({
    points: [centre(0, 0)],
    reaches: false,
  });
});

it('goes as close as it can to what cannot be reached', () => {
  const router = routerFor('....#..', '....#..', '....#..');
  const route = router.find(centre(0, 1), centre(6, 1));
  expect(route.reaches).toBe(false);
  expect(route.points.at(-1)).toEqual(centre(3, 1));
});

it('leaves and reaches a building that stands on blocked ground', () => {
  const router = routerFor('#....', '.....', '....#');
  expect(router.find(centre(0, 0), centre(4, 2)).reaches).toBe(true);
  // Two of them side by side, out in the water.
  expect(routerFor('##..', '##..').find(centre(0, 0), centre(1, 0)).reaches).toBe(true);
});

it('is the same way back', () => {
  const grid = gridOf('.......', '.####..', '....#..', '.##.#..', '.......');
  const [from, to] = [0, 4 * 7 + 6];
  expect(searchTiles(grid, to, from).tiles).toEqual(searchTiles(grid, from, to).tiles.toReversed());
});

it('sets out from where it is, also between the centres of tiles', () => {
  const router = routerFor('.....', '.###.', '.....');
  const from = { x: 3.9, y: 0.2 };
  const route = router.find(from, centre(2, 2));
  expect(route.points[0]).toEqual(from);
  expectClear(router, route.points);
});

it('finds the same way whether it remembers it or not', () => {
  const rows = ['.......', '.####..', '....#..', '.##.#..', '.......'];
  const router = routerFor(...rows);
  const first = router.find(centre(0, 0), centre(6, 4));
  expect(router.find(centre(0, 0), centre(6, 4))).toEqual(first);
  expect(routerFor(...rows).find(centre(0, 0), centre(6, 4))).toEqual(first);
});

it('forgets what was used longest ago', () => {
  const router = new Router(gridOf('......'), 2);
  router.find(centre(0, 0), centre(1, 0));
  router.find(centre(0, 0), centre(2, 0));
  router.find(centre(0, 0), centre(3, 0));
  expect(router.knows(0, 1)).toBe(false);
  expect(router.knows(0, 3)).toBe(true);
});
