import { randomUUID } from 'node:crypto';
import { and, between, eq, ne, sql } from 'drizzle-orm';
import {
  buildingFoundings,
  buildings,
  tileResourceDeposits,
  worldTiles,
  type DbExecutor,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import {
  instanceTransferEntries,
  MINUTE_MS,
  unmetRequirement,
  validatePlacement,
  type CandidateDeposit,
} from '@vanguard/game-engine';
import type {
  BuildingDefinition,
  ConstructBuildingRequest,
  ConstructBuildingResponse,
} from '@vanguard/shared';
import { isUniqueViolation } from '../api/db-errors';
import { AppError } from '../api/errors';
import {
  createBuildingAccount,
  ensurePlayerAccount,
  getBalances,
  getSystemAccountId,
  openBankAccount,
} from '../assets/accounts';
import { createUniqueAsset, postTransaction } from '../assets/ledger';
import { runInWorld } from '../battles/military';
import type { GameContext } from '../context';
import { payFrom, purseOf } from '../logistics/sources';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { completedAt, loadResearch, scheduleCompletion } from '../research/service';
import type { DueEvent } from '../scheduler/handlers';
import { housesBuilders, planProject, reassignBuilders, scheduleProjectEnd } from './projects';
import {
  loadBuildings,
  loadOwnedBuildings,
  statusAt,
  toPublicBuilding,
  type BuildingRecord,
} from './records';

/**
 * Orders construction (spec 6.5, 7). It starts at once if a builder is free, and
 * otherwise when its turn comes (spec 7.4). Placement check, payment, the new asset,
 * the building and its completion event are one database transaction.
 */
export async function constructBuilding(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  request: ConstructBuildingRequest,
): Promise<ConstructBuildingResponse> {
  const definition = ctx.definitions.buildings.get(request.buildingType);
  if (!definition) {
    throw new AppError(400, 'UNKNOWN_BUILDING_TYPE', `Unknown building "${request.buildingType}".`);
  }
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);

  try {
    // One at a time per world, so checks that look at the surroundings (capital
    // radius, deposits) cannot race each other.
    return await runInWorld(ctx, world.id, async (tx, now) => {
      const depositId = await checkPlacement(ctx, tx, world, playerId, definition, request, now);

      const free = await isFree(tx, world.id, playerId, definition);
      const { startsAt, completesAt } = free
        ? { startsAt: now, completesAt: now }
        : await planProject(
            ctx,
            tx,
            { worldId: world.id, playerId },
            now,
            definition.construction.durationMinutes * MINUTE_MS,
          );

      const buildingId = randomUUID();
      const constructionAccountId = await getSystemAccountId(tx, world.id, 'construction');
      const instanceId = await createUniqueAsset(tx, definition.id, constructionAccountId);
      await postTransaction(tx, {
        worldId: world.id,
        type: free ? 'FOUNDING' : 'CONSTRUCTION',
        actorPlayerId: playerId,
        reference: { type: 'building', id: buildingId },
        description: `${free ? 'Founded' : 'Built'} ${definition.name} at (${request.x}, ${request.y})`,
        gameTime: now,
        entries: [
          ...(free
            ? []
            : payFrom(
                ctx.definitions,
                await purseOf(
                  ctx.definitions,
                  tx,
                  world.id,
                  playerId,
                  now,
                  definition.construction.cost,
                ),
                definition.construction.cost,
                constructionAccountId,
              )),
          ...instanceTransferEntries(
            constructionAccountId,
            playerAccountId,
            definition.id,
            instanceId,
          ),
        ],
      });

      await tx.insert(buildings).values({
        id: buildingId,
        worldId: world.id,
        buildingType: definition.id,
        assetInstanceId: instanceId,
        ownerPlayerId: playerId,
        inventoryAccountId: await createBuildingAccount(tx, world.id),
        tileX: request.x,
        tileY: request.y,
        depositId,
        health: definition.health,
        status: free ? 'active' : 'under_construction',
        constructionStartedAt: new Date(startsAt),
        constructionCompletesAt: new Date(completesAt),
        lastProductionAt: free ? new Date(now) : null,
      });
      if (definition.bank) await openBankAccount(tx, world.id, playerId, buildingId);
      if (!free) await scheduleProjectEnd(tx, world.id, buildingId, 'construction', completesAt);
      if (free) await recordFounding(tx, world.id, playerId, definition.id);

      // Another university brings the current research project forward.
      if (definition.research) await scheduleCompletion(ctx, tx, world.id, playerId);

      const [record] = await loadBuildings(tx, eq(buildings.id, buildingId));
      if (!record) throw new Error('New building could not be read back');
      const balances = await getBalances(tx, playerAccountId);
      await publishToWorld(tx, world.id, 'world.building.created', toPublicBuilding(record, now));
      await announceWonder(tx, definition, record, 'has begun to build');
      await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
      const [building] = await loadOwnedBuildings(
        ctx,
        tx,
        world.id,
        eq(buildings.id, buildingId),
        now,
      );
      if (!building) throw new Error('New building could not be read back');
      return { building, balances };
    });
  } catch (error) {
    // Backstops; the world lock should make these unreachable.
    if (isUniqueViolation(error, 'buildings_tile_unique')) {
      throw new AppError(409, 'TILE_OCCUPIED', 'There is already a building here.');
    }
    if (isUniqueViolation(error, 'buildings_deposit_unique')) {
      throw new AppError(409, 'DEPOSIT_IN_USE', 'Another building already works that deposit.');
    }
    throw error;
  }
}

/** Everybody hears about a building of which there can only be one. */
async function announceWonder(
  tx: Transaction,
  definition: BuildingDefinition | undefined,
  building: BuildingRecord,
  what: string,
): Promise<void> {
  if (definition?.limit?.perWorld !== 1) return;
  await publishToWorld(tx, building.worldId, 'world.announcement', {
    message: `${building.ownerName} ${what} the ${definition.name} at (${building.tileX}, ${building.tileY}).`,
  });
}

/** Applies the placement rules. Returns the id of the chosen deposit, if the building needs one. */
async function checkPlacement(
  ctx: GameContext,
  tx: Transaction,
  world: WorldRow,
  playerId: string,
  definition: BuildingDefinition,
  request: ConstructBuildingRequest,
  now: number,
): Promise<number | null> {
  const { x, y } = request;
  const range = definition.placement.deposit?.range ?? 0;
  const standing = await loadBuildings(tx, eq(buildings.worldId, world.id));
  const [tile] = await tx
    .select({ x: worldTiles.x, y: worldTiles.y, terrainId: worldTiles.terrainId })
    .from(worldTiles)
    .where(and(eq(worldTiles.worldId, world.id), eq(worldTiles.x, x), eq(worldTiles.y, y)));

  const inUse = new Set(standing.map((b) => b.depositId));
  const deposits: (CandidateDeposit & { id: number })[] = (
    await tx
      .select({
        id: tileResourceDeposits.id,
        x: worldTiles.x,
        y: worldTiles.y,
        resourceId: tileResourceDeposits.resourceId,
        abundanceGradeId: tileResourceDeposits.abundanceGradeId,
      })
      .from(tileResourceDeposits)
      .innerJoin(worldTiles, eq(worldTiles.id, tileResourceDeposits.tileId))
      .where(
        and(
          eq(worldTiles.worldId, world.id),
          between(worldTiles.x, x - range, x + range),
          between(worldTiles.y, y - range, y + range),
        ),
      )
  ).map((d) => ({ ...d, inUse: inUse.has(d.id) }));

  const chosen = (definition.placement.deposit && request.deposit) || null;
  const result = validatePlacement(
    {
      definition,
      tile: tile ?? null,
      tileOccupied: standing.some((b) => b.tileX === x && b.tileY === y),
      chosenDeposit: chosen,
      deposits,
      rivalCapitals: standing.flatMap((b) => {
        const effects = ctx.definitions.buildings.get(b.buildingType)?.effects;
        return effects && b.ownerPlayerId !== playerId && statusAt(b, now) === 'active'
          ? [{ x: b.tileX, y: b.tileY, protectionRadius: effects.protectionRadius }]
          : [];
      }),
    },
    ctx.definitions,
  );
  if (!result.ok) {
    throw new AppError(result.code === 'TILE_NOT_FOUND' ? 404 : 409, result.code, result.message);
  }
  const research = await loadResearch(ctx.definitions, tx, world.id, [playerId]);
  const unmet = unmetRequirement(ctx.definitions, definition, {
    inWorld: standing.filter((b) => b.buildingType === definition.id).length,
    research: completedAt(research.get(playerId), now),
    buildings: standing
      .filter((b) => b.ownerPlayerId === playerId)
      .map((b) => ({
        type: b.buildingType,
        finished: statusAt(b, now) === 'active',
        population: b.population,
      })),
  });
  if (unmet) throw new AppError(409, unmet.code, unmet.message);
  if (!chosen) return null;
  return (
    deposits.find((d) => d.x === chosen.x && d.y === chosen.y && d.resourceId === chosen.resourceId)
      ?.id ?? null
  );
}

/**
 * Whether the next building of a type costs the player nothing: the first one,
 * and for some types also the one that follows when the last was destroyed.
 */
async function isFree(
  db: DbExecutor,
  worldId: string,
  playerId: string,
  { id, construction }: BuildingDefinition,
): Promise<boolean> {
  if (!construction.freeFirst) return false;
  const founded = await countFoundings(db, worldId, playerId, id);
  if (founded === 0) return true;
  if (!construction.freeAfterLoss) return false;
  const own = await db
    .select({ status: buildings.status })
    .from(buildings)
    .where(
      and(
        eq(buildings.worldId, worldId),
        eq(buildings.ownerPlayerId, playerId),
        eq(buildings.buildingType, id),
      ),
    );
  // Each one lost earns at most one, and only for those who have none left.
  return own.every((b) => b.status === 'destroyed') && founded <= own.length;
}

/** How many buildings of a type the player has had for free. */
async function countFoundings(
  db: DbExecutor,
  worldId: string,
  playerId: string,
  buildingType: string,
): Promise<number> {
  const [row] = await db
    .select({ n: buildingFoundings.count })
    .from(buildingFoundings)
    .where(
      and(
        eq(buildingFoundings.worldId, worldId),
        eq(buildingFoundings.playerId, playerId),
        eq(buildingFoundings.buildingType, buildingType),
      ),
    );
  return row?.n ?? 0;
}

async function recordFounding(
  tx: Transaction,
  worldId: string,
  playerId: string,
  buildingType: string,
): Promise<void> {
  await tx
    .insert(buildingFoundings)
    .values({ worldId, playerId, buildingType, count: 1 })
    .onConflictDoUpdate({
      target: [
        buildingFoundings.worldId,
        buildingFoundings.playerId,
        buildingFoundings.buildingType,
      ],
      set: { count: sql`${buildingFoundings.count} + 1` },
    });
}

export async function listFreeConstructions(
  ctx: GameContext,
  worldId: string,
  playerId: string,
): Promise<string[]> {
  const free: string[] = [];
  for (const d of ctx.definitions.buildings.values()) {
    if (await isFree(ctx.db, worldId, playerId, d)) free.push(d.id);
  }
  return free;
}

/**
 * Makes a finished construction permanent. Production starts from the
 * scheduled completion time, so being processed late costs nothing. Does
 * nothing if the building is already active. The row must be locked.
 */
export async function finishConstruction(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
): Promise<BuildingRecord> {
  if (building.status !== 'under_construction') return building;
  const change = {
    status: 'active' as const,
    lastProductionAt: building.constructionCompletesAt,
  };
  await tx
    .update(buildings)
    .set(change)
    .where(and(eq(buildings.id, building.id), ne(buildings.status, 'destroyed')));
  const finished = { ...building, ...change };
  await publishToWorld(
    tx,
    building.worldId,
    'world.building.completed',
    toPublicBuilding(finished, building.constructionCompletesAt.getTime()),
  );
  await publishToPlayer(tx, building.ownerPlayerId, 'player.notification', {
    message: `${buildingName(ctx, building)} at (${building.tileX}, ${building.tileY}) is complete.`,
  });
  const definition = ctx.definitions.buildings.get(building.buildingType);
  await announceWonder(tx, definition, building, 'has completed');
  return finished;
}

/** Handler for BUILDING_CONSTRUCTION_COMPLETE. */
export async function completeConstruction(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const [building] = await loadBuildings(tx, eq(buildings.id, event.entityId), { lock: true });
  // Destroyed in the meantime, or the event is from before a change of plan.
  if (!building || statusAt(building, event.dueGameTime) !== 'active') return;
  await finishConstruction(ctx, tx, building);
  if (housesBuilders(ctx, building)) {
    const owner = { worldId: building.worldId, playerId: building.ownerPlayerId };
    await reassignBuilders(ctx, tx, owner, event.dueGameTime);
  }
}

export const buildingName = (ctx: GameContext, b: { buildingType: string }) =>
  ctx.definitions.buildings.get(b.buildingType)?.name ?? b.buildingType;
