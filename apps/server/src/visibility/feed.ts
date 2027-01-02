import type { BattleRow } from '@vanguard/db';
import { pointsOf, type MovementLeg } from '@vanguard/game-engine';
import type { AreaRequest, AreaUpdate, Army, ClaimsResponse } from '@vanguard/shared';
import { legOf, loadArmies, toArmy, withHoldings, type ArmyRecord } from '../armies/records';
import { loadBuildings, toPublicBuilding, type BuildingRecord } from '../buildings/records';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { loadConvoys, loadConvoyStates, toConvoy } from '../logistics/convoy-records';
import type { WorldChange } from '../realtime/live';
import { canHoldLand, landSince, loadLand, type WorldLand } from '../territory/service';
import { memoryOf } from '../world/memory';
import { readWorld } from '../world/queue';
import { ChunkGrid } from './chunks';
import { claimsIn, isClaim } from './claims';
import { knowledgeOfBattle, observerOf } from './knowledge';
import { blockKey, blockOf, settlementBlocks } from './settlements';

/**
 * Tells each client what is in the area it looks at, and then what changes
 * there (spec 21.1).
 *
 * The server remembers what each client has been told, and compares that with
 * what it should see. So a client is told once about what comes into view, and
 * once when it leaves, whether the thing moved or the client looked away. What a
 * client has is always right, because it hears of every change to it.
 *
 * Everything happens inside turns of the world, so a client never gets a
 * change before the picture it belongs to, and never misses one between.
 */

export interface Audience {
  update: (update: AreaUpdate) => void;
  /** Something that everybody has to know for placing buildings is different. */
  claimsChanged: () => void;
}

interface Viewer extends Audience {
  worldId: string;
  playerId: string;
  /** What it asked for last, and has not been answered yet. */
  asked: AreaRequest | null;
  watched: ReadonlySet<number>;
  far: boolean;
  followed: readonly string[];
  /** Chunks with a building of the player: armies that go there are always shown. */
  homes: ReadonlySet<number>;
  /** What the player's armies are sent against. */
  targets: ReadonlySet<string>;
  /** Of other players' buildings, armies and convoys: what the client has. */
  known: Set<string>;
  /** Battles in progress that the client has the latest state of. */
  upToDate: Set<string>;
  /** The version of the borders that the client has (see `Territory`). Null until it looks. */
  landVersion: number | null;
}

const NOWHERE = { watched: new Set<number>(), far: false, followed: [] };

export class AreaFeed {
  private readonly viewers = new Set<Viewer>();
  private claims = '';

  constructor(
    private readonly ctx: GameContext,
    private readonly onError: (error: unknown) => void,
  ) {}

  /** Starts telling a client, who sees nothing until it asks. Returns how to ask, and how to end it. */
  join(worldId: string, playerId: string, audience: Audience) {
    const viewer: Viewer = {
      ...audience,
      ...NOWHERE,
      worldId,
      playerId,
      asked: null,
      homes: new Set(),
      targets: new Set(),
      known: new Set(),
      upToDate: new Set(),
      landVersion: null,
    };
    this.viewers.add(viewer);
    return {
      watch: (request: AreaRequest) => this.watch(viewer, request),
      leave: () => void this.viewers.delete(viewer),
    };
  }

  /** Only the latest request counts, if several come before it is their turn. */
  private async watch(viewer: Viewer, request: AreaRequest): Promise<void> {
    const waiting = viewer.asked;
    viewer.asked = { ...request, fresh: request.fresh || waiting?.fresh === true };
    if (waiting) return;
    await readWorld(this.ctx, async () => {
      const { chunks, far, follow, fresh } = viewer.asked!;
      viewer.asked = null;
      const scene = await Scene.of(this.ctx, viewer.worldId);
      const keys = chunks.map(({ x, y }) => scene.grid.key(x, y)).filter((k) => k !== null);
      const comesFar = far && (fresh || !viewer.far);
      Object.assign(viewer, { watched: new Set(keys), far, followed: follow });
      if (fresh) {
        viewer.known.clear();
        viewer.upToDate.clear();
        viewer.landVersion = null;
      }
      await tell(viewer, scene, [], { fresh, lookAround: true, allSettlements: comesFar });
    });
  }

  /** Tells everybody whom it concerns what has just happened. Called inside the turn. */
  async changed(changes: readonly WorldChange[]): Promise<void> {
    // Clients ask for everything again once the world has caught up (spec 19.4).
    if (this.ctx.timers.catchingUp || changes.length === 0 || this.viewers.size === 0) return;
    try {
      const scene = await Scene.of(this.ctx, changes[0]!.worldId);
      const viewers = [...this.viewers].filter((v) => v.worldId === scene.worldId);
      const { buildings } = memoryOf(this.ctx.db);
      const claimsMatter = changes.some((c) => {
        const building = c.kind === 'building' && buildings.get(c.id);
        return building && isClaim(this.ctx.definitions, building.buildingType);
      });
      if (claimsMatter) {
        const claims = JSON.stringify(await scene.claims());
        if (claims !== this.claims) viewers.forEach((v) => v.claimsChanged());
        this.claims = claims;
      }
      for (const viewer of viewers) {
        await tell(viewer, scene, changes, {
          fresh: false,
          lookAround: false,
          allSettlements: false,
        });
      }
    } catch (error) {
      // What it tells has happened all the same, so the command must not fail.
      this.onError(error);
    }
  }
}

/** The world at the moment of a turn. What several viewers need is worked out once. */
class Scene {
  private readonly armyViews = new Map<string, Promise<Army>>();
  private standing: BuildingRecord[] | null = null;
  private moving: Promise<ArmyRecord[]> | null = null;
  private borders: Promise<WorldLand> | null = null;

  private constructor(
    readonly ctx: GameContext,
    readonly worldId: string,
    readonly grid: ChunkGrid,
    /** Game time, ms. */
    readonly now: number,
  ) {}

  static async of(ctx: GameContext, worldId: string): Promise<Scene> {
    const world = memoryOf(ctx.db).worlds.get(worldId);
    if (!world) throw new Error(`There is no world ${worldId}`);
    return new Scene(ctx, worldId, new ChunkGrid(world), await getGameTime(ctx, ctx.db, worldId));
  }

  buildings = () =>
    (this.standing ??= memoryOf(this.ctx.db)
      .buildings.by('world', this.worldId)
      .filter((b) => b.status !== 'destroyed'));
  armies = () => (this.moving ??= loadArmies(this.ctx.db, { worldId: this.worldId }));
  convoys = () => loadConvoys(this.ctx.db, { worldId: this.worldId });
  land = () => (this.borders ??= loadLand(this.ctx, this.ctx.db, this.worldId, this.now));
  claims = (): Promise<ClaimsResponse> => claimsIn(this.ctx.definitions, this.ctx.db, this.worldId);

  /** Everywhere a journey leads, or only its end once it is over. */
  way(leg: MovementLeg): ReadonlySet<number> {
    const { destination, arrivalAt } = leg;
    const points = arrivalAt > this.now ? pointsOf(leg) : [destination];
    const chunks = new Set([this.grid.at(destination)]);
    for (let i = 1; i < points.length; i++) {
      for (const key of this.grid.along(points[i - 1]!, points[i]!)) chunks.add(key);
    }
    return chunks;
  }

  army(record: ArmyRecord): Promise<Army> {
    const view =
      this.armyViews.get(record.id) ??
      withHoldings(this.ctx.definitions, this.ctx.db, [record]).then(([a]) =>
        toArmy(record, a!, null),
      );
    this.armyViews.set(record.id, view);
    return view;
  }
}

const crosses = (way: ReadonlySet<number>, ...areas: readonly ReadonlySet<number>[]) =>
  [...way].some((chunk) => areas.some((area) => area.has(chunk)));

async function tell(
  viewer: Viewer,
  scene: Scene,
  changes: readonly WorldChange[],
  how: { fresh: boolean; lookAround: boolean; allSettlements: boolean },
): Promise<void> {
  const { ctx, grid, now, worldId } = scene;
  const { db, definitions } = ctx;
  const { playerId, known } = viewer;
  const memory = memoryOf(db);
  const own = changes.filter((c) => c.ownerId === playerId);
  const update: AreaUpdate = {
    fresh: how.fresh,
    buildings: [],
    armies: [],
    convoys: [],
    gone: [],
    battles: [],
    own: {
      buildings: own
        .filter((c) => c.kind === 'building')
        .map(({ id }) => ({ id, buildingType: memory.buildings.get(id)?.buildingType ?? '' })),
      armies: own.some((c) => c.kind === 'army'),
      convoys: own.some((c) => c.kind === 'convoy'),
    },
    settlements: null,
    territory: null,
  };

  const { lookAround } = how;
  const changed = new Set(changes.map((c) => c.id));
  /** What may have come into view, or left it. */
  const affected = new Set(changed);
  const ownBuildings = update.own.buildings.length > 0;
  if (lookAround || ownBuildings) {
    const mine = await loadBuildings(db, { worldId, ownerPlayerId: playerId });
    viewer.homes = new Set(mine.map((b) => grid.at({ x: b.tileX, y: b.tileY })));
  }
  if (lookAround || update.own.armies) {
    const before = viewer.targets;
    viewer.targets = new Set(
      (await scene.armies())
        .filter((a) => a.ownerPlayerId === playerId)
        .flatMap((a) => [
          a.pursuitTargetArmyId,
          a.targetBuildingId,
          a.targetConvoyId,
          a.bombard?.id ?? null,
        ])
        .filter((id) => id !== null),
    );
    for (const id of viewer.targets) if (!before.has(id)) affected.add(id);
    for (const id of before) if (!viewer.targets.has(id)) affected.add(id);
  }
  const { watched, far, homes, targets, followed } = viewer;
  const wanted = (id: string) => targets.has(id) || followed.includes(id);

  const observer = await observerOf(definitions, db, { worldId, playerId, now });
  /** Tells about those that are seen and new or different, and about those no longer seen. */
  const compare = async <T extends { id: string; ownerPlayerId: string }>(
    things: readonly T[],
    all: boolean,
    isSeen: (thing: T) => boolean,
    show: (thing: T) => void | Promise<void>,
  ) => {
    for (const thing of things) {
      if (!all && !affected.has(thing.id)) continue;
      const { id } = thing;
      if (thing.ownerPlayerId === playerId || !isSeen(thing)) {
        if (known.delete(id)) update.gone.push(id);
      } else if (changed.has(id) || !known.has(id)) {
        known.add(id);
        await show(thing);
      }
    }
  };
  /** Only what changed, when that is enough. */
  const ofKind = (kind: WorldChange['kind']) => changes.filter((c) => c.kind === kind);
  const buildings = lookAround
    ? scene.buildings()
    : await loadBuildings(db, { ids: [...affected] });
  await compare(
    buildings,
    lookAround,
    (b) =>
      (watched.has(grid.at({ x: b.tileX, y: b.tileY })) || wanted(b.id)) &&
      observer.building(b) !== 'nothing',
    (b) => void update.buildings.push(toPublicBuilding(b, now)),
  );
  const isAttacked = (a: ArmyRecord) =>
    a.nextStrikeAt !== null && memory.buildings.get(a.targetBuildingId)?.ownerPlayerId === playerId;
  // Armies go to the player's buildings, or attack them.
  const allArmies = lookAround || ownBuildings;
  if (allArmies || [...affected].some((id) => memory.armies.get(id))) {
    await compare(
      await scene.armies(),
      allArmies,
      (a) =>
        (crosses(scene.way(legOf(a)), watched, homes) || wanted(a.id) || isAttacked(a)) &&
        observer.army(a, legOf(a)) !== 'nothing',
      async (a) => void update.armies.push(await scene.army(a)),
    );
  }
  if (lookAround || [...affected].some((id) => memory.convoys.get(id))) {
    const convoys = await scene.convoys();
    const shown: typeof convoys = [];
    await compare(
      convoys,
      lookAround,
      (c) =>
        (crosses(scene.way(legOf(c)), watched) || wanted(c.id)) &&
        observer.convoy(c, legOf(c)) !== 'nothing',
      (c) => void shown.push(c),
    );
    const states = await loadConvoyStates(db, shown);
    update.convoys = shown.map((c) => toConvoy(db, c, states.get(c.id)!, null));
  }
  // What is no longer in the world was not among the things above.
  const exists = (c: WorldChange) =>
    c.kind === 'building'
      ? memory.buildings.get(c.id)?.status !== 'destroyed'
      : c.kind === 'army'
        ? memory.armies.get(c.id) !== undefined
        : memory.convoys.get(c.id) !== undefined;
  for (const c of changes) {
    if (c.kind !== 'battle' && !exists(c) && known.delete(c.id)) update.gone.push(c.id);
  }

  const battleInView = (b: BattleRow) =>
    far ||
    watched.has(grid.at({ x: b.locationX, y: b.locationY })) ||
    knowledgeOfBattle(playerId, memory.participants.by('battle', b.id)) === 'inside';
  for (const { id } of ofKind('battle')) {
    viewer.upToDate.delete(id);
    const battle = memory.battles.get(id);
    const goesOn = battle?.status === 'active';
    // Everybody hears that a battle begins or ends: graves are on every map.
    if (goesOn && battle.round > 0 && !battleInView(battle)) continue;
    update.battles.push(id);
    if (goesOn) viewer.upToDate.add(id);
  }
  if (lookAround) {
    for (const b of memory.battles.by('world', worldId)) {
      if (b.status !== 'active' || viewer.upToDate.has(b.id) || !battleInView(b)) continue;
      viewer.upToDate.add(b.id);
      update.battles.push(b.id);
    }
  }

  const touched = ofKind('building').flatMap((c) => memory.buildings.get(c.id) ?? []);
  if (how.allSettlements || (far && touched.length > 0)) {
    const keys = new Map(touched.map((b) => [blockKey(blockOf(b)), blockOf(b)]));
    const there = scene.buildings();
    const blocks = settlementBlocks(
      definitions,
      how.allSettlements ? there : there.filter((b) => keys.has(blockKey(blockOf(b)))),
      now,
    ).map((block) => ({ ...block, parts: block.parts.filter((p) => p.ownerId !== playerId) }));
    for (const block of blocks) keys.delete(blockKey(block));
    update.settlements = {
      all: how.allSettlements,
      blocks: how.allSettlements
        ? blocks.filter((b) => b.parts.length > 0)
        : [...blocks, ...[...keys.values()].map((at) => ({ ...at, parts: [] }))],
    };
  }

  const landMayDiffer = changes.some(
    (c) =>
      c.kind === 'building' && canHoldLand(definitions, memory.buildings.get(c.id)?.buildingType),
  );
  if (lookAround || (landMayDiffer && viewer.landVersion !== null)) {
    const land = await scene.land();
    update.territory = landSince(land, viewer.landVersion ?? 0, how.fresh);
    viewer.landVersion = land.territory.version;
  }

  if (!isEmpty(update)) viewer.update(update);
}

const isEmpty = (u: AreaUpdate) =>
  !u.fresh &&
  !u.settlements &&
  !u.territory &&
  !u.own.armies &&
  !u.own.convoys &&
  [u.buildings, u.armies, u.convoys, u.gone, u.battles, u.own.buildings].every(
    (list) => list.length === 0,
  );
