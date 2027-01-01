import { eq } from 'drizzle-orm';
import {
  buildings,
  productionJobs,
  type DbExecutor,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import {
  distanceBetween,
  MINUTE_MS,
  positionAt,
  repairCost,
  tileCentre,
  transferEntries,
} from '@vanguard/game-engine';
import type { BuildingCommandResponse } from '@vanguard/shared';
import { memoryOf, remember } from '../world/memory';
import { AppError } from '../api/errors';
import {
  ensurePlayerAccount,
  findPlayerAccountId,
  getBalances,
  getSystemAccountId,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { deposit, loadVaults } from '../bank/accounts';
import type { Military } from '../battles/military';
import { runInWorld } from '../world/commands';
import type { GameContext } from '../context';
import { payForOrder } from '../logistics/sources';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { interruptResearch } from '../research/service';
import { scheduleEvent } from '../scheduler/events';
import { buildingName } from './construction';
import { settleBuildings } from './jobs';
import { writeDownProduction } from './production';
import { closeSurroundings } from './surroundings';
import { housesBuilders, planProject, reassignBuilders, scheduleProjectEnd } from './projects';
import {
  loadBuildings,
  loadCurrentJobs,
  loadOwnedBuildings,
  toPublicBuilding,
  workedAt,
  type BuildingRecord,
} from './records';

/**
 * Damage and repair (spec 16.5). A damaged building stops at the moment of the
 * first hit, which `damaged_at` records. Production and jobs look at it when
 * they are calculated, so only research, which adds up several buildings, has
 * to be told.
 */

/** Records what is left of a building after a hit. The building must be locked. */
export async function damageBuilding(
  ctx: GameContext,
  tx: Transaction,
  hit: BuildingRecord,
  health: number,
  /** Game time, ms. */
  at: number,
): Promise<void> {
  const building = await cancelRepair(ctx, tx, hit, at);
  const damagedAt = building.damagedAt ?? new Date(at);
  await changingWork(ctx, tx, building, at, building.damagedAt === null, async () => {
    await remember(
      tx,
      buildings,
      tx
        .update(buildings)
        .set({ health, damagedAt })
        .where(eq(buildings.id, building.id))
        .returning(),
    );
  });
  await publishToWorld(
    tx,
    building.worldId,
    'world.building.changed',
    toPublicBuilding({ ...building, health, damagedAt }, at),
  );
  if (hit.repairCompletesAt || (hit.damagedAt === null && housesBuilders(ctx, hit))) {
    await reassignBuilders(
      ctx,
      tx,
      { worldId: building.worldId, playerId: building.ownerPlayerId },
      at,
    );
  }
}

/** Makes a change that stops or restarts a building. For a university, research has to know. */
export async function changingWork(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  at: number,
  /** Whether it was working before, or will be afterwards. */
  affected: boolean,
  change: () => Promise<void>,
): Promise<void> {
  if (!affected || !ctx.definitions.buildings.get(building.buildingType)?.research) {
    return change();
  }
  const owner = { worldId: building.worldId, playerId: building.ownerPlayerId };
  await interruptResearch(ctx, tx, owner, at, change);
}

/**
 * Pays for a building to be made whole, and orders it. The work takes one of
 * the player's builders (spec 7.4).
 */
export async function repairBuilding(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
): Promise<BuildingCommandResponse> {
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return runInWorld(ctx, world.id, async (tx, now, military) => {
    const [building] = await loadBuildings(tx, { id: buildingId, ownerPlayerId: playerId });
    const definition = building && ctx.definitions.buildings.get(building.buildingType);
    if (!definition) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    if (!building.damagedAt) {
      throw new AppError(409, 'NOT_DAMAGED', 'This building is not damaged.');
    }
    if (building.repairCompletesAt) {
      throw new AppError(409, 'REPAIR_ORDERED', 'Repairs have been ordered already.');
    }
    if (isUnderSiege(ctx, military, building)) {
      throw new AppError(409, 'UNDER_SIEGE', 'Drive the attackers away first.');
    }

    const cost = repairCost(ctx.definitions, definition, building.health);
    const payment = await payForOrder(
      ctx.definitions,
      tx,
      { worldId: world.id, playerId, now },
      cost,
      await getSystemAccountId(tx, world.id, 'construction'),
    );
    if (payment.length > 0)
      await postTransaction(tx, {
        worldId: world.id,
        type: 'REPAIR',
        actorPlayerId: playerId,
        reference: { type: 'building', id: building.id },
        description: `Repairs to ${placeName(ctx, building)}`,
        gameTime: now,
        entries: payment,
      });
    const { startsAt, completesAt } = await planProject(
      ctx,
      tx,
      { worldId: world.id, playerId },
      now,
      ctx.definitions.config.construction.repairMinutes * MINUTE_MS,
    );
    const change = {
      repairStartedAt: new Date(startsAt),
      repairCompletesAt: new Date(completesAt),
    };
    await remember(
      tx,
      buildings,
      tx.update(buildings).set(change).where(eq(buildings.id, building.id)).returning(),
    );
    await scheduleProjectEnd(tx, world.id, building.id, 'repair', completesAt);

    const balances = await getBalances(tx, playerAccountId);
    await publishToWorld(
      tx,
      world.id,
      'world.building.changed',
      toPublicBuilding({ ...building, ...change }, now),
    );
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
    return {
      buildings: await loadOwnedBuildings(ctx, tx, world.id, { id: buildingId }, now),
      balances,
    };
  });
}

/** When the first of the repairs in a world is finished (game time, ms), if there are any. */
export async function nextRepairEnd(tx: DbExecutor, worldId: string): Promise<number | null> {
  const ends = memoryOf(tx)
    .buildings.by('world', worldId)
    .flatMap((b) => b.repairCompletesAt?.getTime() ?? []);
  return ends.length === 0 ? null : Math.min(...ends);
}

/** Finishes the repairs that are due by a moment in game time (ms), each at its own time. */
export async function finishRepairs(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  until: number,
): Promise<void> {
  const due = (await loadBuildings(tx, { worldId })).filter(
    (b) => b.repairCompletesAt && b.repairCompletesAt.getTime() <= until,
  );
  const at = (b: BuildingRecord) => b.repairCompletesAt?.getTime() ?? until;
  for (const b of due.sort((a, z) => at(a) - at(z))) await finishRepair(ctx, tx, b, at(b));
}

/** Makes a building whole. It continues where it stopped. */
async function finishRepair(
  ctx: GameContext,
  tx: Transaction,
  damaged: BuildingRecord,
  now: number,
): Promise<void> {
  const { worldId, ownerPlayerId } = damaged;
  const [building] = await settleBuildings(ctx, tx, [damaged], now);
  const definition = ctx.definitions.buildings.get(damaged.buildingType);
  if (!building || !definition) throw new Error(`Building ${damaged.id} could not be settled`);
  // Until then it had worked, and from now on it continues.
  const stoppedAt = workedAt(ctx.definitions, building, now);

  // What it had produced is written down, because its production restarts now.
  const production = await writeDownProduction(
    ctx,
    tx,
    building,
    now,
    `Produced by ${placeName(ctx, building)} before it was damaged`,
  );

  const change = {
    ...NO_REPAIR,
    health: definition.health,
    damagedAt: null,
    // Time spent on an unfinished unit still counts.
    ...(production && {
      lastProductionAt: new Date(
        Math.max(
          production.lastProductionAt, // Damaged before it was finished.
          now - Math.max(0, stoppedAt - production.lastProductionAt),
        ),
      ),
    }),
  };
  await closeSurroundings(ctx, tx, building, now);
  await changingWork(ctx, tx, building, now, true, async () => {
    await remember(
      tx,
      buildings,
      tx.update(buildings).set(change).where(eq(buildings.id, building.id)).returning(),
    );
  });
  if (now > stoppedAt) await resumeJob(tx, building, now - stoppedAt);
  if (housesBuilders(ctx, building)) {
    await reassignBuilders(ctx, tx, { worldId, playerId: ownerPlayerId }, now);
  }

  await publishToWorld(
    tx,
    worldId,
    'world.building.changed',
    toPublicBuilding({ ...building, ...change }, now),
  );
  await publishToPlayer(tx, ownerPlayerId, 'player.notification', {
    message: `${placeName(ctx, building)} is repaired.`,
  });
}

/**
 * Ends repairs that were ordered but not finished, because the building was hit
 * again. The owner gets the materials back. Does not change what is left of the
 * building, nor what waits for the builder.
 */
export async function cancelRepair(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  /** Game time, ms. */
  at: number,
): Promise<BuildingRecord> {
  if (!building.repairCompletesAt) return building;
  const { worldId, ownerPlayerId } = building;
  const definition = ctx.definitions.buildings.get(building.buildingType);
  const ownerAccountId = await findPlayerAccountId(tx, worldId, ownerPlayerId);
  if (!definition || !ownerAccountId) throw new Error(`Cannot refund repairs of ${building.id}`);
  // Its health is still what it was when they were paid for: every hit ends up here.
  const { currency } = ctx.definitions.config.money;
  const { [currency]: money = 0, ...goods } = repairCost(
    ctx.definitions,
    definition,
    building.health,
  );
  const construction = await getSystemAccountId(tx, worldId, 'construction');
  const refund = transferEntries(construction, ownerAccountId, goods);
  if (money > 0) {
    const vaults = await loadVaults(ctx.definitions, tx, worldId, ownerPlayerId, at);
    refund.push(...deposit(ctx.definitions, vaults, money, construction, 'exceed'));
  }
  if (refund.length > 0)
    await postTransaction(tx, {
      worldId,
      type: 'REPAIR_CANCELLED',
      actorPlayerId: null,
      reference: { type: 'building', id: building.id },
      description: `Repairs to ${placeName(ctx, building)} were interrupted`,
      gameTime: at,
      entries: refund,
    });
  await remember(
    tx,
    buildings,
    tx.update(buildings).set(NO_REPAIR).where(eq(buildings.id, building.id)).returning(),
  );
  const balances = await getBalances(tx, ownerAccountId);
  await publishToPlayer(tx, ownerPlayerId, 'player.assets.changed', { balances });
  await publishToPlayer(tx, ownerPlayerId, 'player.notification', {
    message: `Repairs to ${placeName(ctx, building)} were interrupted. You have the materials back.`,
  });
  return { ...building, ...NO_REPAIR };
}

const NO_REPAIR = { repairStartedAt: null, repairCompletesAt: null };

const placeName = (ctx: GameContext, b: BuildingRecord) =>
  `${buildingName(ctx, b)} at (${b.tileX}, ${b.tileY})`;

/** Moves a paused job by the time it stood still. */
async function resumeJob(tx: Transaction, building: BuildingRecord, pause: number): Promise<void> {
  const job = (await loadCurrentJobs(tx, [building.id])).get(building.id);
  if (!job) return;
  const completesAt = job.completesAt.getTime() + pause;
  await remember(
    tx,
    productionJobs,
    tx
      .update(productionJobs)
      .set({
        startedAt: new Date(job.startedAt.getTime() + pause),
        completesAt: new Date(completesAt),
      })
      .where(eq(productionJobs.id, job.id))
      .returning(),
  );
  await scheduleEvent(tx, {
    worldId: building.worldId,
    type: 'MANUFACTURING_COMPLETE',
    entityType: 'production_job',
    entityId: job.id,
    due: { gameTime: completesAt },
  });
}

/** Whether an army that is ordered to attack the building is there, fighting or not. */
function isUnderSiege(ctx: GameContext, { state, now }: Military, b: BuildingRecord): boolean {
  const position = tileCentre({ x: b.tileX, y: b.tileY });
  const { engagementRadius } = ctx.definitions.config.battle;
  return [...state.armies.values()].some(
    (a) =>
      a.target?.order === 'attack' &&
      a.target.buildingId === b.id &&
      distanceBetween(positionAt(a.leg, now), position) <= engagementRadius,
  );
}
