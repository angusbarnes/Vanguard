import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
  buildings,
  playerResearch,
  type DbExecutor,
  type PlayerResearchRow,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import {
  missingPrerequisites,
  researchCompletesAt,
  researchProgressAt,
  type CompletedResearch,
  type DefinitionRegistry,
  type ResearchProject,
  type ResearchSource,
} from '@vanguard/game-engine';
import type { ResearchResponse, StartResearchResponse } from '@vanguard/shared';
import { isUniqueViolation } from '../api/db-errors';
import { AppError } from '../api/errors';
import { ensurePlayerAccount, getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../battles/military';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { payFrom, purseOf } from '../logistics/sources';
import { publishToPlayer } from '../realtime/publish';
import { scheduleEvent } from '../scheduler/events';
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
    playerIds.map((id) => [id, { completed: [], project: null, universities: [] }]),
  );
  if (playerIds.length === 0) return states;

  const pointsPerHour = new Map(
    [...registry.buildings.values()].flatMap((d) =>
      d.research ? [[d.id, d.research.pointsPerHour] as const] : [],
    ),
  );
  const universities = await db
    .select({
      playerId: buildings.ownerPlayerId,
      type: buildings.buildingType,
      completesAt: buildings.constructionCompletesAt,
    })
    .from(buildings)
    .where(
      and(
        eq(buildings.worldId, worldId),
        inArray(buildings.ownerPlayerId, [...playerIds]),
        inArray(buildings.buildingType, [...pointsPerHour.keys()]),
        ne(buildings.status, 'destroyed'),
        isNull(buildings.damagedAt),
      ),
    )
    .orderBy(asc(buildings.constructionCompletesAt), asc(buildings.id));
  for (const u of universities) {
    states.get(u.playerId)?.universities.push({
      activeFrom: u.completesAt.getTime(),
      pointsPerHour: pointsPerHour.get(u.type) ?? 0,
    });
  }

  const rows = await db
    .select()
    .from(playerResearch)
    .where(
      and(eq(playerResearch.worldId, worldId), inArray(playerResearch.playerId, [...playerIds])),
    )
    .orderBy(asc(playerResearch.completedAt), asc(playerResearch.id));
  for (const row of rows) {
    const state = states.get(row.playerId);
    if (!state) continue;
    if (row.completedAt) {
      state.completed.push({
        researchId: row.researchId,
        completedAt: row.completedAt.getTime(),
      });
    } else {
      state.project = {
        row,
        completesAt: completionTime(registry, row, state.universities),
      };
    }
  }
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

/** Null for research that was removed from the definitions. */
function toProject(registry: DefinitionRegistry, row: PlayerResearchRow): ResearchProject | null {
  const points = registry.research.get(row.researchId)?.points;
  if (points === undefined) return null;
  return { countedFrom: row.countedFrom.getTime(), banked: row.bankedProgress, points };
}

/**
 * Completed research together with the predicted completion of the current
 * project. Whoever uses this compares the times with "now", which makes a
 * project that is due count as complete before the worker gets to it.
 */
export function knownCompletions(state: PlayerResearchState | undefined): CompletedResearch[] {
  if (!state) return [];
  const { completed, project } = state;
  return project && project.completesAt !== null
    ? [...completed, { researchId: project.row.researchId, completedAt: project.completesAt }]
    : completed;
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
  const { project } = state;
  const due = project !== null && project.completesAt !== null && project.completesAt <= now;
  return {
    completed: (due ? knownCompletions(state) : state.completed).map((c) => ({
      researchId: c.researchId,
      completedAt: iso(c.completedAt),
    })),
    project:
      project && !due
        ? {
            researchId: project.row.researchId,
            startedAt: project.row.startedAt.toISOString(),
            bankedProgress: project.row.bankedProgress,
            countedFrom: project.row.countedFrom.toISOString(),
            completesAt: project.completesAt === null ? null : iso(project.completesAt),
          }
        : null,
    universities: state.universities.map((u) => ({ ...u, activeFrom: iso(u.activeFrom) })),
  };
}

export async function getResearch(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<ResearchResponse> {
  const now = await getGameTime(ctx, ctx.db, world.id);
  return toResponse(await loadPlayerResearch(ctx, ctx.db, world.id, playerId), now);
}

/** Pays for a project and starts it. One at a time per player. */
export async function startResearch(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  researchId: string,
): Promise<StartResearchResponse> {
  const definition = ctx.definitions.research.get(researchId);
  if (!definition) {
    throw new AppError(400, 'UNKNOWN_RESEARCH', `Unknown research "${researchId}".`);
  }
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);

  try {
    return await runInWorld(ctx, world.id, async (tx, now) => {
      const state = await loadPlayerResearch(ctx, tx, world.id, playerId);
      const completed = completedAt(state, now);
      if (completed.has(researchId)) {
        throw new AppError(409, 'RESEARCH_COMPLETED', `${definition.name} is already complete.`);
      }
      if (state.project) {
        if (!completed.has(state.project.row.researchId)) throw researchInProgress();
        await finishProject(ctx, tx, state.project);
      }
      const missing = missingPrerequisites(ctx.definitions, researchId, completed);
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

      const [row] = await tx
        .insert(playerResearch)
        .values({
          worldId: world.id,
          playerId,
          researchId,
          startedAt: new Date(now),
          countedFrom: new Date(now),
        })
        .returning();
      if (!row) throw new Error('Research insert returned no row');
      const cost = payFrom(
        ctx.definitions,
        await purseOf(ctx.definitions, tx, world.id, playerId, now, definition.cost),
        definition.cost,
        await getSystemAccountId(tx, world.id, 'research'),
      );
      if (cost.length > 0) {
        await postTransaction(tx, {
          worldId: world.id,
          type: 'RESEARCH_STARTED',
          actorPlayerId: playerId,
          reference: { type: 'player_research', id: row.id },
          description: `Started research: ${definition.name}`,
          gameTime: now,
          entries: cost,
        });
      }
      await scheduleCompletion(ctx, tx, world.id, playerId);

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
    if (isUniqueViolation(error, 'player_research_one_in_progress')) throw researchInProgress();
    if (isUniqueViolation(error, 'player_research_once')) throw researchInProgress();
    throw error;
  }
}

const researchInProgress = () =>
  new AppError(409, 'RESEARCH_IN_PROGRESS', 'You are already researching something.');

/**
 * Schedules the completion of the player's current project, if any. Called
 * when a project starts and when a university is placed, which brings it
 * forward. The event for the old, later time is then a no-op.
 */
export async function scheduleCompletion(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  playerId: string,
): Promise<void> {
  const { project } = await loadPlayerResearch(ctx, tx, worldId, playerId);
  if (!project || project.completesAt === null) return;
  await scheduleEvent(tx, {
    worldId,
    type: 'RESEARCH_COMPLETE',
    entityType: 'player_research',
    entityId: project.row.id,
    due: { gameTime: project.completesAt },
  });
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
  const { project, universities } = await loadPlayerResearch(ctx, tx, worldId, playerId);
  if (project && project.completesAt !== null && project.completesAt <= at) {
    await finishProject(ctx, tx, project);
  } else if (project) {
    const counted = toProject(ctx.definitions, project.row);
    const from = Math.max(at, project.row.countedFrom.getTime());
    if (counted) {
      await tx
        .update(playerResearch)
        .set({
          bankedProgress: researchProgressAt(counted, universities, from),
          countedFrom: new Date(from),
        })
        .where(eq(playerResearch.id, project.row.id));
    }
  }
  await change();
  await scheduleCompletion(ctx, tx, worldId, playerId);
  if (project) {
    await publishToPlayer(tx, playerId, 'player.research.changed', {
      researchId: project.row.researchId,
    });
  }
}

/** Records completion at the calculated time, however late this happens. */
async function finishProject(
  ctx: GameContext,
  tx: Transaction,
  { row, completesAt }: ResearchProjectState,
): Promise<void> {
  if (completesAt === null) throw new Error('Cannot finish research that has no completion time');
  const finished = await tx
    .update(playerResearch)
    .set({ status: 'completed', completedAt: new Date(completesAt) })
    .where(and(eq(playerResearch.id, row.id), eq(playerResearch.status, 'in_progress')))
    .returning({ id: playerResearch.id });
  if (finished.length === 0) return; // Someone else was first.
  const name = ctx.definitions.research.get(row.researchId)?.name ?? row.researchId;
  await publishToPlayer(tx, row.playerId, 'player.research.changed', {
    researchId: row.researchId,
  });
  await publishToPlayer(tx, row.playerId, 'player.notification', {
    message: `Research complete: ${name}.`,
  });
}

/** Handler for RESEARCH_COMPLETE. */
export async function completeResearch(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const [row] = await tx
    .select()
    .from(playerResearch)
    .where(eq(playerResearch.id, event.entityId))
    .for('update');
  if (!row || row.status !== 'in_progress') return; // An earlier event already did it.

  const { project } = await loadPlayerResearch(ctx, tx, event.worldId, row.playerId);
  if (!project || project.completesAt === null) return;
  if (project.completesAt > event.dueGameTime) {
    // The definition was changed after this was scheduled, or a university stopped.
    await scheduleCompletion(ctx, tx, event.worldId, row.playerId);
    return;
  }
  await finishProject(ctx, tx, project);
}
