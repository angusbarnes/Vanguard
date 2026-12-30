import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  buildings,
  productionJobs,
  type ProductionJobRow,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import { assetName, jobTotals, transferEntries } from '@vanguard/game-engine';
import type { BuildingCommandResponse, StartJobRequest } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { ensurePlayerAccount, getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../battles/military';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { completedAt, loadResearch } from '../research/service';
import { scheduleEvent } from '../scheduler/events';
import type { DueEvent } from '../scheduler/handlers';
import { buildingName, finishConstruction } from './construction';
import {
  isJobDue,
  loadBuildings,
  loadCurrentJobs,
  loadOwnedBuildings,
  statusAt,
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
  const recipe = ctx.definitions.recipes.get(recipeId);
  if (!recipe) throw new AppError(400, 'UNKNOWN_RECIPE', `Unknown recipe "${recipeId}".`);
  const { maxJobQuantity } = ctx.definitions.config;
  if (quantity > maxJobQuantity) {
    throw new AppError(400, 'QUANTITY_TOO_LARGE', `One job can make at most ${maxJobQuantity}.`);
  }
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);

  return runInWorld(ctx, world.id, async (tx, now) => {
    const [locked] = await loadBuildings(
      tx,
      and(eq(buildings.id, buildingId), eq(buildings.ownerPlayerId, playerId)),
      { lock: true },
    );
    if (!locked) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    if (statusAt(locked, now) !== 'active') {
      throw new AppError(409, 'BUILDING_NOT_READY', 'This building is still under construction.');
    }
    const name = buildingName(ctx, locked);
    if (!recipe.madeAt.includes(locked.buildingType)) {
      throw new AppError(409, 'RECIPE_NOT_AVAILABLE', `${recipe.name} is not made at a ${name}.`);
    }
    if (locked.damagedAt) {
      throw new AppError(
        409,
        'BUILDING_DAMAGED',
        `This ${name.toLowerCase()} must be repaired first.`,
      );
    }
    await settleBuildings(ctx, tx, [locked], now);
    if ((await loadCurrentJobs(tx, [buildingId])).has(buildingId)) {
      throw new AppError(409, 'BUILDING_BUSY', 'This building is already working on something.');
    }
    if (recipe.requiresResearch) {
      const research = await loadResearch(ctx.definitions, tx, world.id, [playerId]);
      if (!completedAt(research.get(playerId), now).has(recipe.requiresResearch)) {
        const required = ctx.definitions.research.get(recipe.requiresResearch);
        throw new AppError(
          409,
          'RESEARCH_REQUIRED',
          `${recipe.name} requires research: ${required?.name ?? recipe.requiresResearch}.`,
        );
      }
    }

    const { inputs, outputs, durationMs } = jobTotals(recipe, quantity);
    const jobId = randomUUID();
    const completesAt = now + durationMs;
    const payment = transferEntries(
      playerAccountId,
      await getSystemAccountId(tx, world.id, 'manufacturing'),
      inputs,
    );
    if (payment.length > 0) {
      await postTransaction(tx, {
        worldId: world.id,
        type: 'JOB_STARTED',
        actorPlayerId: playerId,
        reference: { type: 'production_job', id: jobId },
        description: `${name} at (${locked.tileX}, ${locked.tileY}) started ${quantity} × ${recipe.name}`,
        gameTime: now,
        entries: payment,
      });
    }
    await tx.insert(productionJobs).values({
      id: jobId,
      buildingId,
      recipeId: recipe.id,
      quantity,
      outputs,
      startedAt: new Date(now),
      completesAt: new Date(completesAt),
    });
    await scheduleEvent(tx, {
      worldId: world.id,
      type: 'MANUFACTURING_COMPLETE',
      entityType: 'production_job',
      entityId: jobId,
      dueGameTime: completesAt,
    });

    const balances = await getBalances(tx, playerAccountId);
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId });
    return {
      buildings: await loadOwnedBuildings(ctx, tx, world.id, eq(buildings.id, buildingId), now),
      balances,
    };
  });
}

/**
 * Makes everything that is due by `now` permanent: finished construction and
 * finished jobs. Commands do this first, so they never depend on how far the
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
    settled.push(
      statusAt(b, now) === 'active' ? await finishConstruction(tx, b, buildingName(ctx, b)) : b,
    );
    const job = jobs.get(b.id);
    if (job && isJobDue(ctx.definitions, b, job, now)) await finishJob(ctx, tx, b, job);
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
  const where = `${buildingName(ctx, building)} at (${building.tileX}, ${building.tileY})`;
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
