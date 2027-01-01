import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import {
  buildings,
  productionJobs,
  type ProductionJobRow,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import { assetName, boostAt, drawFrom, jobTotals, transferEntries } from '@vanguard/game-engine';
import type { BuildingCommandResponse, RecipeDefinition, StartJobRequest } from '@vanguard/shared';
import { AppError } from '../api/errors';
import {
  ensurePlayerAccount,
  findPlayerAccountId,
  getBalances,
  getSystemAccountId,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../battles/military';
import type { GameContext } from '../context';
import { payFrom, suppliesFor } from '../logistics/sources';
import { publishToPlayer } from '../realtime/publish';
import { completedAt, loadResearch } from '../research/service';
import { scheduleEvent } from '../scheduler/events';
import type { DueEvent } from '../scheduler/handlers';
import { buildingName, finishConstruction } from './construction';
import {
  isJobDue,
  loadBoosts,
  loadBuildings,
  loadCurrentJobs,
  loadOwnedBuildings,
  statusAt,
  workedAt,
  type BuildingRecord,
} from './records';

/**
 * Production jobs (spec 11.2, 12.2): manufacturing and recruitment are the
 * same thing, a building turning inputs into outputs over time.
 */

/** Pays for a batch and starts it. */
export async function startJob(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  { recipeId, quantity }: StartJobRequest,
): Promise<BuildingCommandResponse> {
  const recipe = requireRecipe(ctx, recipeId);
  const { maxJobQuantity } = ctx.definitions.config;
  if (quantity > maxJobQuantity) {
    throw new AppError(400, 'QUANTITY_TOO_LARGE', `One job can make at most ${maxJobQuantity}.`);
  }
  return changeProduction(ctx, world, playerId, buildingId, async (tx, building, now) => {
    const name = buildingName(ctx, building);
    if (modeOf(ctx, building) === 'continuous') {
      throw new AppError(409, 'WORKS_CONTINUOUSLY', `A ${name.toLowerCase()} makes no batches.`);
    }
    if (building.continuousRecipeId) {
      throw new AppError(
        409,
        'WORKS_CONTINUOUSLY',
        `This ${name.toLowerCase()} works continuously. Stop that first.`,
      );
    }
    if (building.damagedAt) {
      throw new AppError(
        409,
        'BUILDING_DAMAGED',
        `This ${name.toLowerCase()} must be repaired first.`,
      );
    }
    await requireAvailable(ctx, tx, building, recipe, now);
    if ((await loadCurrentJobs(tx, [buildingId])).has(buildingId)) {
      throw new AppError(409, 'BUILDING_BUSY', 'This building is already working on something.');
    }
    await beginJob(ctx, tx, building, recipe, { quantity, at: now, actorPlayerId: playerId });
  });
}

/**
 * Sets what a building makes continuously, or stops it. A unit or batch in
 * progress is finished in either case, because it has been paid for.
 */
export async function setRecipe(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  recipeId: string | null,
): Promise<BuildingCommandResponse> {
  const recipe = recipeId === null ? null : requireRecipe(ctx, recipeId);
  return changeProduction(ctx, world, playerId, buildingId, async (tx, building, now) => {
    if (modeOf(ctx, building) === 'batch') {
      const name = buildingName(ctx, building).toLowerCase();
      throw new AppError(409, 'WORKS_IN_BATCHES', `A ${name} does not work continuously.`);
    }
    if (recipe) await requireAvailable(ctx, tx, building, recipe, now);
    await tx
      .update(buildings)
      .set({ continuousRecipeId: recipeId })
      .where(eq(buildings.id, building.id));
    if (!(await loadCurrentJobs(tx, [buildingId])).has(buildingId)) {
      await continueProduction(ctx, tx, { ...building, continuousRecipeId: recipeId }, now);
    }
  });
}

/** Runs a command about what a finished building makes. It is locked and up to date. */
async function changeProduction(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  command: (tx: Transaction, building: BuildingRecord, now: number) => Promise<void>,
): Promise<BuildingCommandResponse> {
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return runInWorld(ctx, world.id, async (tx, now) => {
    const locked = await loadBuildings(
      tx,
      and(eq(buildings.id, buildingId), eq(buildings.ownerPlayerId, playerId)),
      { lock: true },
    );
    const [building] = await settleBuildings(ctx, tx, locked, now);
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    if (building.status !== 'active') {
      throw new AppError(409, 'BUILDING_NOT_READY', 'This building is still under construction.');
    }
    await command(tx, building, now);
    const balances = await getBalances(tx, playerAccountId);
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId });
    return {
      buildings: await loadOwnedBuildings(ctx, tx, world.id, eq(buildings.id, buildingId), now),
      balances,
    };
  });
}

const modeOf = (ctx: GameContext, b: BuildingRecord) =>
  ctx.definitions.buildings.get(b.buildingType)?.recipeMode ?? 'batch';

function requireRecipe(ctx: GameContext, recipeId: string): RecipeDefinition {
  const recipe = ctx.definitions.recipes.get(recipeId);
  if (!recipe) throw new AppError(400, 'UNKNOWN_RECIPE', `Unknown recipe "${recipeId}".`);
  return recipe;
}

/** The recipe must belong to the building, and its owner must have done the research. */
async function requireAvailable(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  recipe: RecipeDefinition,
  now: number,
): Promise<void> {
  if (!recipe.madeAt.includes(building.buildingType)) {
    throw new AppError(
      409,
      'RECIPE_NOT_AVAILABLE',
      `${recipe.name} is not made at a ${buildingName(ctx, building)}.`,
    );
  }
  if (!recipe.requiresResearch) return;
  const { worldId, ownerPlayerId } = building;
  const research = await loadResearch(ctx.definitions, tx, worldId, [ownerPlayerId]);
  if (!completedAt(research.get(ownerPlayerId), now).has(recipe.requiresResearch)) {
    const required = ctx.definitions.research.get(recipe.requiresResearch);
    throw new AppError(
      409,
      'RESEARCH_REQUIRED',
      `${recipe.name} requires research: ${required?.name ?? recipe.requiresResearch}.`,
    );
  }
}

/** Takes the inputs from the owner and starts a job. The building must be locked and free. */
async function beginJob(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  recipe: RecipeDefinition,
  job: {
    quantity: number;
    /** Game time, ms. */
    at: number;
    /** Null when a continuous building goes on by itself. */
    actorPlayerId: string | null;
  },
): Promise<ProductionJobRow> {
  const { worldId } = building;
  const { quantity, at } = job;
  // How fast it works is decided when it starts, whatever happens around it later (spec 7.6).
  const boosts = (await loadBoosts(ctx.definitions, tx, worldId, [building])).get(building.id);
  const speed = boostAt(boosts ?? [], 'work_speed', at);
  const { inputs, outputs, durationMs } = jobTotals(recipe, quantity, speed);
  const jobId = randomUUID();
  const payment = payFrom(
    ctx.definitions,
    await suppliesFor(ctx.definitions, tx, building, at),
    inputs,
    await getSystemAccountId(tx, worldId, 'manufacturing'),
  );
  if (payment.length > 0) {
    await postTransaction(tx, {
      worldId,
      type: 'JOB_STARTED',
      actorPlayerId: job.actorPlayerId,
      reference: { type: 'production_job', id: jobId },
      description: `${placeName(ctx, building)} started ${quantity} × ${recipe.name}`,
      gameTime: at,
      entries: payment,
    });
  }
  const completesAt = at + durationMs;
  const [row] = await tx
    .insert(productionJobs)
    .values({
      id: jobId,
      buildingId: building.id,
      recipeId: recipe.id,
      quantity,
      outputs,
      startedAt: new Date(at),
      completesAt: new Date(completesAt),
      createdAt: ctx.wallClock.now(),
    })
    .returning();
  if (!row) throw new Error('Job insert returned no row');
  await scheduleEvent(tx, {
    worldId,
    type: 'MANUFACTURING_COMPLETE',
    entityType: 'production_job',
    entityId: jobId,
    due: { gameTime: completesAt },
  });
  return row;
}

/**
 * Starts the next unit in a continuous building. Null if it is not set to
 * anything, stands still because of damage, or its owner lacks the inputs. The
 * building must be locked and free.
 */
async function continueProduction(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  /** Game time, ms. */
  at: number,
): Promise<ProductionJobRow | null> {
  const recipe = ctx.definitions.recipes.get(building.continuousRecipeId ?? '');
  if (!recipe || workedAt(ctx.definitions, building, at) < at) return null;
  const sources = await suppliesFor(ctx.definitions, tx, building, at);
  const { missing } = drawFrom(ctx.definitions, recipe.inputs, sources);
  if (Object.keys(missing).length > 0) return null;
  return beginJob(ctx, tx, building, recipe, { quantity: 1, at, actorPlayerId: null });
}

/**
 * Lets continuous buildings that had run out of inputs go on. Everything that
 * brings a player something ends with this (see `withMilitary`), so that they
 * never wait longer than they must. Whatever is due must be done by `at`.
 */
export async function resumeProduction(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  /** Game time, ms. */
  at: number,
): Promise<void> {
  const waiting = await tx
    .select({ id: buildings.id })
    .from(buildings)
    .leftJoin(
      productionJobs,
      and(eq(productionJobs.buildingId, buildings.id), eq(productionJobs.status, 'in_progress')),
    )
    .where(
      and(
        eq(buildings.worldId, worldId),
        eq(buildings.status, 'active'),
        isNotNull(buildings.continuousRecipeId),
        isNull(productionJobs.id),
      ),
    );
  if (waiting.length === 0) return;
  const locked = await loadBuildings(
    tx,
    inArray(
      buildings.id,
      waiting.map((b) => b.id),
    ),
    { lock: true },
  );
  for (const building of locked) {
    if (!(await continueProduction(ctx, tx, building, at))) continue;
    const { ownerPlayerId, id } = building;
    const balances = await getBalances(tx, await ownerAccountId(tx, building));
    await publishToPlayer(tx, ownerPlayerId, 'player.assets.changed', { balances });
    await publishToPlayer(tx, ownerPlayerId, 'player.building.changed', { buildingId: id });
  }
}

async function ownerAccountId(tx: Transaction, b: BuildingRecord): Promise<string> {
  const accountId = await findPlayerAccountId(tx, b.worldId, b.ownerPlayerId);
  if (!accountId) throw new Error(`Player ${b.ownerPlayerId} owns buildings but has no account`);
  return accountId;
}

const placeName = (ctx: GameContext, b: BuildingRecord) =>
  `${buildingName(ctx, b)} at (${b.tileX}, ${b.tileY})`;

/**
 * Makes everything that is due by `now` permanent: finished construction and
 * finished jobs, with those that follow in a continuous building. Commands do this first, so they never depend on how far the
 * worker has got. The rows must be locked. Buildings still under construction
 * are returned unchanged.
 */
export async function settleBuildings(
  ctx: GameContext,
  tx: Transaction,
  locked: readonly BuildingRecord[],
  now: number,
): Promise<BuildingRecord[]> {
  const jobs = await loadCurrentJobs(
    tx,
    locked.map((b) => b.id),
  );
  const settled: BuildingRecord[] = [];
  for (const b of locked) {
    settled.push(statusAt(b, now) === 'active' ? await finishConstruction(ctx, tx, b) : b);
    let job = jobs.get(b.id) ?? null;
    while (job && isJobDue(ctx.definitions, b, job, now)) {
      await finishJob(ctx, tx, b, job);
      const { recipeId, completesAt } = job;
      job = await continueProduction(ctx, tx, b, completesAt.getTime());
      if (!job && b.continuousRecipeId && !b.damagedAt) {
        const made = ctx.definitions.recipes.get(recipeId)?.name.toLowerCase() ?? recipeId;
        await publishToPlayer(tx, b.ownerPlayerId, 'player.notification', {
          message: `${placeName(ctx, b)} has nothing left to make ${made} from.`,
        });
      }
    }
  }
  return settled;
}

/** Delivers a job into its building, dated when it was due. */
async function finishJob(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  job: ProductionJobRow,
): Promise<void> {
  await tx.update(productionJobs).set({ status: 'completed' }).where(eq(productionJobs.id, job.id));
  const made = Object.entries(job.outputs)
    .map(([id, n]) => `${n} × ${assetName(ctx.definitions, id)}`)
    .join(', ');
  const where = placeName(ctx, building);
  await postTransaction(tx, {
    worldId: building.worldId,
    type: 'JOB_COMPLETED',
    actorPlayerId: null,
    reference: { type: 'production_job', id: job.id },
    description: `${where} finished ${made}`,
    gameTime: job.completesAt.getTime(),
    entries: transferEntries(
      await getSystemAccountId(tx, building.worldId, 'manufacturing'),
      building.inventoryAccountId,
      job.outputs,
    ),
  });
  await publishToPlayer(tx, building.ownerPlayerId, 'player.building.changed', {
    buildingId: building.id,
  });
  // One that works continuously would never stop talking.
  if (building.continuousRecipeId) return;
  await publishToPlayer(tx, building.ownerPlayerId, 'player.notification', {
    message: `${where} finished ${made}.`,
  });
}

/** Handler for MANUFACTURING_COMPLETE. */
export async function completeJob(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const [found] = await tx
    .select({ buildingId: productionJobs.buildingId })
    .from(productionJobs)
    .where(eq(productionJobs.id, event.entityId));
  if (!found) return;
  const locked = await loadBuildings(tx, eq(buildings.id, found.buildingId), { lock: true });
  // Finds nothing due if a command settled this building first.
  await settleBuildings(ctx, tx, locked, event.dueGameTime);
}
