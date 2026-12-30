import { and, desc, eq, exists, inArray, sql, type SQL } from 'drizzle-orm';
import {
  armies,
  battleParticipants,
  battleRounds,
  battles,
  players,
  playerSettings,
  type BattleParticipantRow,
  type BattleRow,
  type DbExecutor,
  type WorldRow,
} from '@vanguard/db';
import { subtractUnits, unitTotal } from '@vanguard/game-engine';
import type { Battle, BattleDetailResponse } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { loadParticipants } from './military';

/** Battle queries (spec 20.7). Everyone sees sizes; players who took part see compositions. */

/** Finished battles listed: the player's own history, and the latest of anyone, whose graves are on the map. */
const OWN_BATTLES = 20;
const RECENT_BATTLES = 50;

/** Battles in progress, then finished ones, newest first. */
export async function listBattles(
  db: DbExecutor,
  world: WorldRow,
  playerId: string,
): Promise<Battle[]> {
  const active = await db
    .select()
    .from(battles)
    .where(and(eq(battles.worldId, world.id), eq(battles.status, 'active')))
    .orderBy(desc(battles.startedAt));
  const finished = (where?: SQL) =>
    db
      .select()
      .from(battles)
      .where(and(eq(battles.worldId, world.id), eq(battles.status, 'completed'), where))
      .orderBy(desc(battles.completedAt), battles.id);
  const recent = await finished().limit(RECENT_BATTLES);
  const own = await finished(
    exists(
      db
        .select({ one: sql`1` })
        .from(battleParticipants)
        .where(
          and(
            eq(battleParticipants.battleId, battles.id),
            eq(battleParticipants.ownerPlayerId, playerId),
          ),
        ),
    ),
  ).limit(OWN_BATTLES);
  const listed = new Set(recent.map((b) => b.id));
  // Own battles that are not among the recent ones are older than all of those.
  return toBattles(db, [...active, ...recent, ...own.filter((b) => !listed.has(b.id))], playerId);
}

export async function getBattle(
  db: DbExecutor,
  world: WorldRow,
  playerId: string,
  battleId: string,
): Promise<BattleDetailResponse> {
  const rows = await db
    .select()
    .from(battles)
    .where(and(eq(battles.id, battleId), eq(battles.worldId, world.id)));
  const [battle] = await toBattles(db, rows, playerId);
  if (!battle) throw battleNotFound();

  const sideOf = new Map(battle.armies.map((a) => [a.armyId, a.side]));
  const rounds = await db
    .select()
    .from(battleRounds)
    .where(eq(battleRounds.battleId, battleId))
    .orderBy(battleRounds.round);
  return {
    battle,
    rounds: rounds.map((r) => {
      const lost: [number, number] = [0, 0];
      for (const [armyId, units] of Object.entries(r.losses)) {
        lost[sideOf.get(armyId) === 1 ? 0 : 1] += unitTotal(units);
      }
      return {
        round: r.round,
        at: r.resolvedAt.toISOString(),
        lost,
        left: [r.sizeOne, r.sizeTwo],
      };
    }),
  };
}

export const battleNotFound = () =>
  new AppError(404, 'BATTLE_NOT_FOUND', 'There is no such battle.');

async function toBattles(
  db: DbExecutor,
  rows: readonly BattleRow[],
  playerId: string,
): Promise<Battle[]> {
  const participants = await loadParticipants(
    db,
    rows.map((b) => b.id),
  );
  const names = await loadNames(db, participants);
  return rows.map((b) => {
    const present = participants.filter((p) => p.battleId === b.id);
    const tookPart = present.some((p) => p.ownerPlayerId === playerId);
    return {
      id: b.id,
      name: b.name,
      location: { x: b.locationX, y: b.locationY },
      startedAt: b.startedAt.toISOString(),
      completedAt: b.completedAt?.toISOString() ?? null,
      nextRoundAt: b.nextRoundAt?.toISOString() ?? null,
      round: b.round,
      winner: b.winner,
      armies: present.map((p) => {
        const units = subtractUnits(p.initialUnits, p.losses);
        return {
          armyId: p.armyId,
          number: names.get(p.armyId)?.number ?? 0,
          ownerId: p.ownerPlayerId,
          ownerName: names.get(p.armyId)?.ownerName ?? '',
          side: p.side,
          status: p.status,
          joinedAt: p.joinedAt.toISOString(),
          leftAt: p.leftAt?.toISOString() ?? null,
          initialSize: unitTotal(p.initialUnits),
          size: unitTotal(units),
          units: tookPart ? units : null,
          losses: tookPart ? p.losses : null,
        };
      }),
    };
  });
}

/** Also of armies that no longer exist. */
async function loadNames(db: DbExecutor, participants: readonly BattleParticipantRow[]) {
  if (participants.length === 0) return new Map<string, { number: number; ownerName: string }>();
  const rows = await db
    .select({
      id: armies.id,
      number: armies.number,
      username: players.username,
      displayName: playerSettings.displayName,
    })
    .from(armies)
    .innerJoin(players, eq(players.id, armies.ownerPlayerId))
    .leftJoin(playerSettings, eq(playerSettings.playerId, players.id))
    .where(
      inArray(
        armies.id,
        participants.map((p) => p.armyId),
      ),
    );
  return new Map(
    rows.map((r) => [r.id, { number: r.number, ownerName: r.displayName ?? r.username }]),
  );
}
