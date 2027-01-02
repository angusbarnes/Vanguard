import {
  playerResearch,
  type DbExecutor,
  type PlayerResearchRow,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import {
  bankProgress,
  missingPrerequisites,
  researchCompletesAt,
  type CompletedResearch,
  type DefinitionRegistry,
  type ResearchProject,
  type ResearchSource,
} from '@vanguard/game-engine';
import type { BuyMaterials, ResearchResponse, StartResearchResponse } from '@vanguard/shared';
import { byAge, byId } from '../buildings/records';
import { addRow, changeRow, memoryOf, saveChanges } from '../world/memory';
import { readWorld } from '../world/queue';
import { isUniqueViolation } from '../api/db-errors';
import { AppError } from '../api/errors';
import { ensurePlayerAccount, getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../world/commands';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { payForOrder } from '../logistics/sources';
import { buyMissing } from '../market/materials';
import { publishToPlayer } from '../realtime/publish';
import type { DueEvent } from '../scheduler/handlers';

/**
 * Research (spec 11.1). Progress follows from the moments the player's
 * universities became active. It is stored only when one of them stops or
 * starts again, by `interruptResearch`.
 */

export interface ResearchProjectState {
  row: PlayerResearchRow;
  /** When it will be, or was, finished. Null if no university works on it. */
  completesAt: number | null;
}

export interface PlayerResearchState {
  completed: CompletedResearch[];
  project: ResearchProjectState | null;
  /** What follows the project, in its order, and when each would be finished. */
  queue: ResearchProjectState[];
  /** Without the damaged ones. */
  universities: ResearchSource[];
}

/**
 * Research of several players. A university under construction has a fixed
 * completion time, so it is part of the prediction from the day it is placed.
 */
export async function loadResearch(
  registry: DefinitionRegistry,
  db: DbExecutor,
  worldId: string,
  playerIds: readonly string[],
): Promise<Map<string, PlayerResearchState>> {
  const states = new Map<string, PlayerResearchState>(
    playerIds.map((id) => [id, { completed: [], project: null, queue: [], universities: [] }]),
  );
  if (playerIds.length === 0) return states;

  const pointsPerHour = new Map(
    [...registry.buildings.values()].flatMap((d) =>
      d.research ? [[d.id, d.research.pointsPerHour] as const] : [],
    ),
  );
  const memory = memoryOf(db);
  const universities = playerIds
    .flatMap((id) => memory.buildings.by('owner', id))
    .filter(
      (b) =>
        pointsPerHour.has(b.buildingType) &&
        b.worldId === worldId &&
        b.status !== 'destroyed' &&
        b.damagedAt === null,
    )
    .sort(byAge);
  for (const u of universities) {
    states.get(u.ownerPlayerId)?.universities.push({
      activeFrom: u.constructionCompletesAt.getTime(),
      pointsPerHour: pointsPerHour.get(u.buildingType) ?? 0,
    });
  }

  const rows = playerIds
    .flatMap((id) => memory.research.by('player', id))
    .filter((r) => r.worldId === worldId)
    .sort(
      (a, b) =>
        (a.completedAt?.getTime() ?? 0) - (b.completedAt?.getTime() ?? 0) ||
        (a.queuePosition ?? 0) - (b.queuePosition ?? 0) ||
        byId(a, b),
    );
  for (const row of rows) {
    const state = states.get(row.playerId);
    if (!state) continue;
    if (row.completedAt) {
      state.completed.push({
        researchId: row.researchId,
        completedAt: row.completedAt.getTime(),
      });
    } else if (row.status === 'in_progress') {
      state.project = {
        row,
        completesAt: completionTime(registry, row, state.universities),
      };
    } else {
      state.queue.push({ row, completesAt: null });
    }
  }
  for (const state of states.values()) predictQueue(registry, state);
  return states;
}

function completionTime(
  registry: DefinitionRegistry,
  row: PlayerResearchRow,
  universities: readonly ResearchSource[],
): number | null {
  const project = toProject(registry, row);
  return project && researchCompletesAt(project, universities);
}

/** Each one that waits begins when the one before it is finished (spec 11.1). */
function predictQueue(registry: DefinitionRegistry, state: PlayerResearchState): void {
  let from = state.project?.completesAt ?? null;
  for (const waiting of state.queue) {
    if (from === null) return;
    const points = registry.research.get(waiting.row.researchId)?.points;
    if (points === undefined) return;
    from = researchCompletesAt({ countedFrom: from, banked: 0, points }, state.universities);
    waiting.completesAt = from;
  }
}

/** Null for research that was removed from the definitions. */
function toProject(registry: DefinitionRegistry, row: PlayerResearchRow): ResearchProject | null {
  const points = registry.research.get(row.researchId)?.points;
  if (points === undefined) return null;
  return { countedFrom: row.countedFrom.getTime(), banked: row.bankedProgress, points };
}

/**
 * Completed research together with the predicted completion of the current
 * project and of those that wait for it. Whoever uses this compares the times
 * with "now", which makes a project that is due count as complete before the
 * worker gets to it.
 */
export function knownCompletions(state: PlayerResearchState | undefined): CompletedResearch[] {
  if (!state) return [];
  const { completed, project, queue } = state;
  const predicted = [...(project ? [project] : []), ...queue].flatMap(({ row, completesAt }) =>
    completesAt === null ? [] : [{ researchId: row.researchId, completedAt: completesAt }],
  );
  return [...completed, ...predicted];
}

export function completedAt(state: PlayerResearchState | undefined, now: number): Set<string> {
  return new Set(
    knownCompletions(state)
      .filter((c) => c.completedAt <= now)
      .map((c) => c.researchId),
  );
}

const loadPlayerResearch = async (
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
  playerId: string,
): Promise<PlayerResearchState> => {
  const state = (await loadResearch(ctx.definitions, db, worldId, [playerId])).get(playerId);
  if (!state) throw new Error('Research state missing for the requested player');
  return state;
};

function toResponse(state: PlayerResearchState, now: number): ResearchResponse {
  const iso = (time: number) => new Date(time).toISOString();
  const isDue = ({ completesAt }: ResearchProjectState) =>
    completesAt !== null && completesAt <= now;
  // The worker may not have come round to what is due.
  const ordered = [...(state.project ? [state.project] : []), ...state.queue];
  const [current, ...queue] = ordered.filter((p) => !isDue(p));
  const completed = knownCompletions(state).filter((c) => c.completedAt <= now);
  // One that took over from a finished one began when that did.
  const before = ordered[ordered.indexOf(current!) - 1];
  const handedOver = current !== undefined && current !== state.project && before?.completesAt;
  return {
    completed: completed.map((c) => ({
      researchId: c.researchId,
      completedAt: iso(c.completedAt),
    })),
    project: current
      ? {
          researchId: current.row.researchId,
          startedAt: handedOver ? iso(handedOver) : current.row.startedAt.toISOString(),
          bankedProgress: current.row.bankedProgress,
          countedFrom: handedOver ? iso(handedOver) : current.row.countedFrom.toISOString(),
          completesAt: current.completesAt === null ? null : iso(current.completesAt),
        }
      : null,
    queue: queue.map((p) => ({
      researchId: p.row.researchId,
      completesAt: p.completesAt === null ? null : iso(p.completesAt),
    })),
    universities: state.universities.map((u) => ({ ...u, activeFrom: iso(u.activeFrom) })),
  };
}

export async function getResearch(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<ResearchResponse> {
  return readWorld(ctx, async () => {
    const now = await getGameTime(ctx, ctx.db, world.id);
    return toResponse(await loadPlayerResearch(ctx, ctx.db, world.id, playerId), now);
  });
}

/**
 * Pays for a project. It starts at once if nothing else is in progress, and
 * otherwise waits its turn: one at a time, with a few lined up (spec 11.1).
 */
export async function startResearch(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  researchId: string,
  buy?: BuyMaterials,
): Promise<StartResearchResponse> {
  const definition = ctx.definitions.research.get(researchId);
  if (!definition) {
    throw new AppError(400, 'UNKNOWN_RESEARCH', `Unknown research "${researchId}".`);
  }
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);

  try {
    return await runInWorld(ctx, world.id, async (tx, now) => {
      await finishDue(ctx, tx, { worldId: world.id, playerId }, now);
      const state = await loadPlayerResearch(ctx, tx, world.id, playerId);
      const completed = completedAt(state, now);
      if (completed.has(researchId)) {
        throw new AppError(409, 'RESEARCH_COMPLETED', `${definition.name} is already complete.`);
      }
      const ahead = [...(state.project ? [state.project] : []), ...state.queue].map(
        (p) => p.row.researchId,
      );
      if (ahead.includes(researchId)) throw researchOrdered();
      const { queueLength } = ctx.definitions.config.research;
      if (state.project && state.queue.length >= queueLength) {
        throw new AppError(
          409,
          'RESEARCH_QUEUE_FULL',
          `Only ${queueLength} projects can wait behind the one in progress.`,
        );
      }
      // What is ahead of it will be complete by the time that its turn comes.
      const missing = missingPrerequisites(
        ctx.definitions,
        researchId,
        new Set([...completed, ...ahead]),
      );
      if (missing.length > 0) {
        const names = missing.map((id) => ctx.definitions.research.get(id)?.name ?? id);
        throw new AppError(
          409,
          'PREREQUISITE_MISSING',
          `${definition.name} requires ${names.join(' and ')}.`,
        );
      }
      if (!state.universities.some((u) => u.activeFrom <= now)) {
        throw new AppError(
          409,
          'NO_UNIVERSITY',
          'Research needs a finished, undamaged university.',
        );
      }

      const queued = state.project !== null;
      const row = addRow(tx, playerResearch, {
        worldId: world.id,
        playerId,
        researchId,
        status: queued ? 'queued' : 'in_progress',
        queuePosition: queued ? state.queue.length + 1 : null,
        startedAt: new Date(now),
        countedFrom: new Date(now),
      });
      if (!row) throw new Error('Research insert returned no row');
      const who = { worldId: world.id, playerId, now };
      const bought = await buyMissing(ctx, tx, who, {
        cost: definition.cost,
        buy,
        purpose: `research: ${definition.name}`,
        reference: { type: 'player_research', id: row.id },
      });
      const cost = await payForOrder(
        ctx.definitions,
        tx,
        who,
        definition.cost,
        await getSystemAccountId(tx, world.id, 'research'),
        bought,
      );
      if (cost.length > 0) {
        await postTransaction(tx, {
          worldId: world.id,
          type: 'RESEARCH_STARTED',
          actorPlayerId: playerId,
          reference: { type: 'player_research', id: row.id },
          description: `${queued ? 'Queued' : 'Started'} research: ${definition.name}`,
          gameTime: now,
          entries: cost,
        });
      }

      const balances = await getBalances(tx, playerAccountId);
      await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
      await publishToPlayer(tx, playerId, 'player.research.changed', { researchId });
      return {
        research: toResponse(await loadPlayerResearch(ctx, tx, world.id, playerId), now),
        balances,
      };
    });
  } catch (error) {
    // Two requests at once: the database lets only one of them in.
    if (isUniqueViolation(error, 'player_research_one_in_progress')) throw researchOrdered();
    if (isUniqueViolation(error, 'player_research_once')) throw researchOrdered();
    throw error;
  }
}

const researchOrdered = () =>
  new AppError(409, 'RESEARCH_IN_PROGRESS', 'You have ordered that already.');

/** Completes what is due by `at`, and so lets those that waited for it take their turn. */
async function finishDue(
  ctx: GameContext,
  tx: Transaction,
  { worldId, playerId }: { worldId: string; playerId: string },
  at: number,
): Promise<void> {
  for (;;) {
    const { project } = await loadPlayerResearch(ctx, tx, worldId, playerId);
    if (!project || project.completesAt === null || project.completesAt > at) return;
    await finishProject(ctx, tx, project);
  }
}

/**
 * Saves the progress of the player's project, if any, and then lets `change`
 * stop or restart one of their universities. From this moment on progress is
 * counted with the universities that are left.
 */
export async function interruptResearch(
  ctx: GameContext,
  tx: Transaction,
  owner: { worldId: string; playerId: string },
  /** Game time, ms. */
  at: number,
  change: () => Promise<void>,
): Promise<void> {
  const { worldId, playerId } = owner;
  await finishDue(ctx, tx, owner, at);
  const { project, universities } = await loadPlayerResearch(ctx, tx, worldId, playerId);
  if (project) {
    const counted = toProject(ctx.definitions, project.row);
    if (counted) {
      const { banked, countedFrom } = bankProgress(counted, universities, at);
      changeRow(tx, playerResearch, project.row.id, {
        bankedProgress: banked,
        countedFrom: new Date(countedFrom),
      });
    }
  }
  await change();
  if (project) {
    await publishToPlayer(tx, playerId, 'player.research.changed', {
      researchId: project.row.researchId,
    });
  }
}

/**
 * Records completion at the calculated time, however late this happens, and
 * gives the universities to the next one in the queue from that moment.
 */
async function finishProject(
  ctx: GameContext,
  tx: Transaction,
  { row, completesAt }: ResearchProjectState,
): Promise<void> {
  if (completesAt === null) throw new Error('Cannot finish research that has no completion time');
  if (memoryOf(tx).research.get(row.id)?.status !== 'in_progress') return; // It is finished.
  changeRow(tx, playerResearch, row.id, {
    status: 'completed',
    completedAt: new Date(completesAt),
  });
  const name = ctx.definitions.research.get(row.researchId)?.name ?? row.researchId;
  await publishToPlayer(tx, row.playerId, 'player.research.changed', {
    researchId: row.researchId,
  });
  await publishToPlayer(tx, row.playerId, 'player.notification', {
    message: `Research complete: ${name}.`,
  });
  await startNext(tx, row.worldId, row.playerId, completesAt);
}

async function startNext(
  tx: Transaction,
  worldId: string,
  playerId: string,
  /** Game time, ms. */
  at: number,
): Promise<void> {
  const waiting = memoryOf(tx)
    .research.by('player', playerId)
    .filter((r) => r.worldId === worldId && r.status === 'queued')
    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
  if (waiting.length === 0) return;
  // The database allows one in progress at a time, so the finished one goes first.
  await saveChanges(tx);
  for (const [i, row] of waiting.entries()) {
    changeRow(
      tx,
      playerResearch,
      row.id,
      i === 0
        ? {
            status: 'in_progress',
            queuePosition: null,
            startedAt: new Date(at),
            countedFrom: new Date(at),
          }
        : { queuePosition: i },
    );
  }
}

/** Handler for RESEARCH_COMPLETE. */
export async function completeResearch(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const row = memoryOf(tx).research.get(event.entityId);
  if (!row) return;
  const { project } = await loadPlayerResearch(ctx, tx, event.worldId, row.playerId);
  // What happened to armies at the same moment may have stopped a university.
  if (!project || project.completesAt === null || project.completesAt > event.dueGameTime) return;
  await finishProject(ctx, tx, project);
}
