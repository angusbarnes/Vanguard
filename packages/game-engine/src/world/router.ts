import { distanceBetween, tileCentre, type MapPoint } from '../military/movement';
import {
  closestReachable,
  isClear,
  isEnclosed,
  nearestOpen,
  searchTiles,
  type TileRoute,
  type TravelGrid,
} from './tile-search';

/**
 * Routes between two places on one grid, remembered (spec 12.8). A search only
 * depends on the terrain and on the two tiles, so what one player's convoy has
 * found serves everybody's.
 */

export interface Route {
  /** From the start to the end, both included: one point if it cannot move at all. */
  points: MapPoint[];
  /** False if there is no way: then it ends as close to the goal as one can get. */
  reaches: boolean;
}

export type RouteFinder = (
  from: MapPoint,
  to: MapPoint,
  /** The far end has to be ground that can be crossed, and not a building on a mountain say. */
  onLand?: boolean,
) => Route;

/** How far it is along a route, in tiles. */
export const routeLength = ({ points }: Pick<Route, 'points'>): number =>
  points.reduce((sum, p, i) => (i === 0 ? 0 : sum + distanceBetween(points[i - 1]!, p)), 0);

/** Routes that are kept. A route takes some hundred bytes. */
const REMEMBERED = 10_000;

export class Router {
  private readonly routes = new Map<string, TileRoute>();

  constructor(
    readonly grid: TravelGrid,
    private readonly limit = REMEMBERED,
  ) {}

  tileAt({ x, y }: MapPoint): number {
    const { width, height } = this.grid;
    const within = (n: number, size: number) => Math.min(Math.max(Math.floor(n), 0), size - 1);
    return within(y, height) * width + within(x, width);
  }

  /** Whether the way between two tiles is known already. */
  knows(from: number, to: number): boolean {
    return this.recall(from, to) !== undefined;
  }

  /** Keeps what was found elsewhere, in a worker say. */
  remember(from: number, to: number, route: TileRoute): void {
    this.routes.set(`${from}:${to}`, route);
    if (this.routes.size > this.limit) this.routes.delete(this.routes.keys().next().value!);
  }

  private recall(from: number, to: number): TileRoute | undefined {
    const key = `${from}:${to}`;
    const found = this.routes.get(key);
    if (found) {
      // The longest unused is forgotten first.
      this.routes.delete(key);
      this.routes.set(key, found);
      return found;
    }
    // Where there is a way, it is the same way back.
    const back = this.routes.get(`${to}:${from}`);
    return back?.reaches ? { tiles: back.tiles.toReversed(), reaches: true } : undefined;
  }

  find: RouteFinder = (from, to, onLand = false) => {
    const [start, goal] = [this.tileAt(from), this.tileAt(to)];
    // In the middle of ground that it cannot cross, it makes straight for the edge.
    if (isEnclosed(this.grid, start)) {
      const out = nearestOpen(this.grid, start);
      if (out !== null) {
        const rest = this.find(this.centre(out), to, onLand);
        return { ...rest, points: [from, ...rest.points] };
      }
    }
    if (onLand && !this.grid.open[goal]) {
      const near = closestReachable(this.grid, start, goal);
      const points = near === start ? [from] : this.find(from, this.centre(near)).points;
      return { points, reaches: false };
    }
    let route = this.recall(start, goal);
    if (!route) {
      route = searchTiles(this.grid, start, goal);
      this.remember(start, goal, route);
    }
    return this.fit(route, from, to, start, goal);
  };

  private centre(tile: number): MapPoint {
    const { width } = this.grid;
    return tileCentre({ x: tile % width, y: Math.floor(tile / width) });
  }

  /** Puts the exact places at the two ends of a way over tiles. */
  private fit(
    { tiles, reaches }: TileRoute,
    from: MapPoint,
    to: MapPoint,
    start: number,
    goal: number,
  ): Route {
    const points = tiles.map((t) => this.centre(t));
    // Nowhere to go: it stays where it is.
    if (!reaches && points.length === 1) return { points: [from], reaches };
    if (reaches) points[points.length - 1] = to;
    const next = points[1];
    // It may set out from anywhere on a tile. Straight on if that is possible, else by the centre.
    if (next && isClear(this.grid, from, next, start, goal)) points[0] = from;
    else if (distanceBetween(from, points[0]!) > 1e-9) points.unshift(from);
    return { points, reaches };
  }
}
