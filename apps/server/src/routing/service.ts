import { Worker } from 'node:worker_threads';
import { eq } from 'drizzle-orm';
import { worldTiles, type DbExecutor } from '@vanguard/db';
import {
  buildTravelGrid,
  Router,
  type DefinitionRegistry,
  type MapPoint,
  type TileRoute,
} from '@vanguard/game-engine';
import { memoryOf } from '../world/memory';

/**
 * The ways over land of each world (spec 12.8). The router answers at once, as
 * the simulation needs it to. What can be foreseen, such as a player asking how
 * long a journey would take, is searched for in a worker thread first, so that
 * the world does not wait for it.
 */
export class RouteService {
  /** By world and the terrain that stops. Terrain never changes while the game runs. */
  private readonly routers = new Map<string, Router>();
  private readonly keys = new WeakMap<Router, string>();
  private worker: Worker | null = null;
  /** Grids that the worker has. */
  private readonly sent = new Set<string>();
  private readonly pending = new Map<number, (route: TileRoute | null) => void>();
  private lastRequest = 0;

  constructor(private readonly definitions: DefinitionRegistry) {}

  /**
   * The ways in a world for what moves in one way (spec 12.8). Classes that the
   * same terrain stops share them. Only inside a turn.
   */
  async of(db: DbExecutor, worldId: string, movement: string): Promise<Router> {
    const blocking = [...this.definitions.terrain.values()]
      .filter((terrain) => terrain.blocks?.includes(movement))
      .map((terrain) => terrain.id)
      .sort();
    const key = `${worldId}:${blocking.join()}`;
    const known = this.routers.get(key);
    if (known) return known;
    const world = memoryOf(db).worlds.get(worldId);
    if (!world) throw new Error(`There is no world ${worldId}`);
    const tiles = await db
      .select({ x: worldTiles.x, y: worldTiles.y, terrainId: worldTiles.terrainId })
      .from(worldTiles)
      .where(eq(worldTiles.worldId, worldId));
    const closed = new Set(
      tiles.filter((t) => blocking.includes(t.terrainId)).map((t) => t.y * world.width + t.x),
    );
    const router = new Router(
      buildTravelGrid(world.width, world.height, (x, y) => !closed.has(y * world.width + x)),
    );
    this.routers.set(key, router);
    this.keys.set(router, key);
    return router;
  }

  /**
   * Has the way between two places searched for, without holding up anything.
   * Never call this in a turn. Should the worker fail, the router searches itself.
   */
  async prepare(router: Router, from: MapPoint, to: MapPoint): Promise<void> {
    const [start, goal] = [router.tileAt(from), router.tileAt(to)];
    if (router.knows(start, goal)) return;
    const key = this.keys.get(router)!;
    const route = await new Promise<TileRoute | null>((resolve) => {
      const id = ++this.lastRequest;
      this.pending.set(id, resolve);
      const worker = (this.worker ??= this.startWorker());
      worker.postMessage({
        id,
        key,
        grid: this.sent.has(key) ? undefined : router.grid,
        from: start,
        to: goal,
      });
      this.sent.add(key);
    });
    if (route) router.remember(start, goal, route);
  }

  async close(): Promise<void> {
    await this.worker?.terminate();
  }

  private startWorker(): Worker {
    const worker = new Worker(new URL('./worker.mjs', import.meta.url));
    worker.on('message', ({ id, route }: { id: number; route: TileRoute }) => {
      this.pending.get(id)?.(route);
      this.pending.delete(id);
    });
    const gone = () => {
      if (this.worker !== worker) return;
      this.worker = null;
      this.sent.clear();
      for (const resolve of this.pending.values()) resolve(null);
      this.pending.clear();
    };
    worker.on('error', gone);
    worker.on('exit', gone);
    // It must not keep the server running by itself.
    worker.unref();
    return worker;
  }
}
