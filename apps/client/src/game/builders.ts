import { distanceBetween, HOUR_MS, MINUTE_MS, type MapPoint } from '@vanguard/game-engine';
import type { MapBuilding, Period, TileCoordinate } from './bridge';

/**
 * The builders that are seen on the map (spec 17.8). They are decoration: the
 * server knows only which projects are in progress, and each client makes up its
 * own builders for them. So nothing waits for a builder to arrive, and two
 * players may see them in different places. Times are game time in ms, so that
 * builders keep up with a faster clock and stand still during a pause.
 */

const TILES_PER_MS = 300 / HOUR_MS;
/** How long a builder works at one corner of the tile before going to the next. */
const CORNER_MS = 3 * MINUTE_MS;
/** Where a builder's feet are at each corner, clockwise, from the corner of the tile. */
const CORNERS: readonly MapPoint[] = [
  { x: 0.2, y: 0.45 },
  { x: 0.8, y: 0.45 },
  { x: 0.8, y: 0.92 },
  { x: 0.2, y: 0.92 },
];

interface Job extends Period {
  key: string;
  ownerId: string;
  colour: number;
  site: TileCoordinate;
}

interface Builder {
  id: number;
  ownerId: string;
  colour: number;
  /** Null on the way home. */
  job: Job | null;
  from: MapPoint;
  to: MapPoint;
  leftAt: number;
}

export interface BuilderView {
  id: number;
  /** Of their employer. */
  colour: number;
  /** In tiles. */
  position: MapPoint;
  /** Where to, while walking. Null while working. */
  walkingTo: MapPoint | null;
}

export class BuilderCrew {
  private jobs: Job[] = [];
  private capitals: { ownerId: string; at: MapPoint }[] = [];
  private builders: Builder[] = [];
  private nextId = 1;

  setBuildings(buildings: readonly MapBuilding[]): void {
    this.jobs = buildings.flatMap((b) => {
      const job = (kind: string, period: Period): Job => ({
        ...period,
        key: `${b.id}:${kind}`,
        ownerId: b.ownerId,
        colour: b.colour,
        site: { x: b.x, y: b.y },
      });
      return [
        ...(b.underConstruction ? [job('construction', b.construction)] : []),
        ...(b.repair ? [job('repair', b.repair)] : []),
      ];
    });
    this.capitals = buildings
      .filter((b) => b.radius !== null)
      .map((b) => ({ ownerId: b.ownerId, at: { x: b.x + 0.5, y: b.y + 0.5 } }));
  }

  /** Gives every project in progress a builder, and tells where they all are. */
  update(now: number): BuilderView[] {
    const active = this.jobs.filter((j) => j.startsAt <= now && now < j.completesAt);
    const byKey = new Map(active.map((j) => [j.key, j]));
    const staffed = new Set<string>();
    const free: Builder[] = [];
    for (const builder of this.builders) {
      const job = builder.job && byKey.get(builder.job.key);
      if (job) staffed.add(job.key);
      else free.push(builder);
    }
    let open = active.filter((j) => !staffed.has(j.key));

    // Whoever has finished goes on to the nearest project without a builder, or home.
    for (const builder of free) {
      const wasWorking = builder.job !== null;
      const leftAt = Math.min(now, builder.job?.completesAt ?? now);
      const position = place(builder, leftAt).position;
      const next = nearest(
        open.filter((j) => j.ownerId === builder.ownerId),
        position,
        (j) => centre(j.site),
      );
      if (next) {
        open = open.filter((j) => j !== next);
        const to = nearestCorner(next.site, position);
        Object.assign(builder, { job: next, from: position, to, leftAt });
      } else if (wasWorking) {
        const to = this.nearestCapital(builder.ownerId, position) ?? position;
        Object.assign(builder, { job: null, from: position, to, leftAt });
      }
    }

    // The others come from the capital. They left when the work began, even if nobody watched.
    for (const job of open) {
      const home = this.nearestCapital(job.ownerId, centre(job.site));
      const to = nearestCorner(job.site, home ?? centre(job.site));
      this.builders.push({
        id: this.nextId++,
        ownerId: job.ownerId,
        colour: job.colour,
        job,
        from: home ?? to,
        to,
        leftAt: job.startsAt,
      });
    }

    this.builders = this.builders.filter((b) => b.job || now < arrivalAt(b));
    return this.builders.map((b) => ({ id: b.id, colour: b.colour, ...place(b, now) }));
  }

  private nearestCapital(ownerId: string, to: MapPoint): MapPoint | undefined {
    const own = this.capitals.filter((c) => c.ownerId === ownerId);
    return nearest(own, to, (c) => c.at)?.at;
  }
}

const centre = (tile: TileCoordinate): MapPoint => ({ x: tile.x + 0.5, y: tile.y + 0.5 });

const corner = (tile: TileCoordinate, i: number): MapPoint => {
  const { x, y } = CORNERS[i % CORNERS.length]!;
  return { x: tile.x + x, y: tile.y + y };
};

const nearestCorner = (tile: TileCoordinate, from: MapPoint): MapPoint =>
  nearest(
    CORNERS.map((_, i) => corner(tile, i)),
    from,
    (c) => c,
  )!;

function nearest<T>(all: readonly T[], to: MapPoint, at: (item: T) => MapPoint): T | undefined {
  let best: T | undefined;
  for (const item of all) {
    if (!best || distanceBetween(at(item), to) < distanceBetween(at(best), to)) best = item;
  }
  return best;
}

const arrivalAt = (b: Builder) => b.leftAt + distanceBetween(b.from, b.to) / TILES_PER_MS;

/** On the way, or at one of the corners, or between two of them. */
function place(b: Builder, now: number): { position: MapPoint; walkingTo: MapPoint | null } {
  const arrival = arrivalAt(b);
  if (now < arrival || !b.job) return walk(b.from, b.to, b.leftAt, now);
  const { site } = b.job;
  const first = CORNERS.findIndex((_, i) => distanceBetween(corner(site, i), b.to) < 1e-6);
  const visits = Math.floor((now - arrival) / CORNER_MS);
  if (visits === 0) return { position: b.to, walkingTo: null };
  return walk(
    corner(site, first + visits - 1),
    corner(site, first + visits),
    arrival + visits * CORNER_MS,
    now,
  );
}

function walk(from: MapPoint, to: MapPoint, leftAt: number, now: number) {
  const distance = distanceBetween(from, to);
  const walked = Math.max(0, now - leftAt) * TILES_PER_MS;
  if (walked >= distance) return { position: to, walkingTo: null };
  const part = walked / distance;
  return {
    position: { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part },
    walkingTo: to,
  };
}
