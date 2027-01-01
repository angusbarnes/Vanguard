import { and, desc, eq, exists, inArray, sql, type SQL } from 'drizzle-orm';
import {
  armies,
  battleParticipants,
  battleRounds,
  battles,
  honoredGraves,
  players,
  playerSettings,
  type BattleParticipantRow,
  type BattleRow,
  type DbExecutor,
  type WorldRow,
} from '@vanguard/db';
import { subtractUnits, unitTotal } from '@vanguard/game-engine';
import type { Battle, BattleArmy, BattleDetailResponse } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { transact } from '../realtime/live';
import { knowledgeOfBattle } from '../visibility/knowledge';
import { readWorld } from '../world/queue';
import { publishToPlayer } from '../realtime/publish';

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

/** Some battles, without those that do not exist. */
export async function getBattles(
  db: DbExecutor,
  world: WorldRow,
  playerId: string,
  ids: readonly string[],
): Promise<Battle[]> {
  const rows = await db
    .select()
    .from(battles)
    .where(and(eq(battles.worldId, world.id), inArray(battles.id, [...ids])));
  return toBattles(db, rows, playerId);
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
      // Only those who took part learn what the armies fought with.
      const owners = battle.armies.map((a) => ({ ownerPlayerId: a.ownerId }));
      const tookPart = knowledgeOfBattle(playerId, owners) === 'inside';
      const conditions = Object.fromEntries(
        Object.entries(r.conditions).map(([armyId, { supply, ...rest }]) => {
          const own = battle.armies.some((a) => a.armyId === armyId && a.ownerId === playerId);
          return [armyId, { ...rest, supply: own && supply ? supply : null }];
        }),
      );
      const lost: [number, number] = [0, 0];
      for (const [armyId, units] of Object.entries(r.losses)) {
        lost[sideOf.get(armyId) === 1 ? 0 : 1] += unitTotal(units);
      }
      return {
        round: r.round,
        at: r.resolvedAt.toISOString(),
        lost,
        left: [r.sizeOne, r.sizeTwo],
        conditions: tookPart ? conditions : null,
      };
    }),
  };
}

export const battleNotFound = () =>
  new AppError(404, 'BATTLE_NOT_FOUND', 'There is no such battle.');

/** Also those of battles that are long over, so these come from the database. */
async function loadParticipants(
  db: DbExecutor,
  battleIds: readonly string[],
): Promise<BattleParticipantRow[]> {
  if (battleIds.length === 0) return [];
  return db
    .select()
    .from(battleParticipants)
    .where(inArray(battleParticipants.battleId, [...battleIds]))
    .orderBy(battleParticipants.joinedAt, battleParticipants.armyId);
}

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
  const honored = await loadHonored(
    db,
    playerId,
    rows.map((b) => b.id),
  );
  return rows.map((b) => {
    const present = participants.filter((p) => p.battleId === b.id);
    const tookPart = knowledgeOfBattle(playerId, present) === 'inside';
    return {
      id: b.id,
      name: b.name,
      location: { x: b.locationX, y: b.locationY },
      startedAt: b.startedAt.toISOString(),
      completedAt: b.completedAt?.toISOString() ?? null,
      nextRoundAt: b.nextRoundAt?.toISOString() ?? null,
      round: b.round,
      winner: b.winner,
      honored: honored.has(b.id),
      armies: present.map((p) => {
        const units = subtractUnits(p.initialUnits, p.losses);
        return {
          armyId: p.armyId,
          name: names.get(p.armyId)?.name ?? '',
          ownerId: p.ownerPlayerId,
          ownerName: names.get(p.armyId)?.ownerName ?? '',
          ownerColour: names.get(p.armyId)?.ownerColour ?? 1,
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

/** Clears the grave of a finished battle from the player's own map. */
export async function honorGrave(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  battleId: string,
): Promise<void> {
  const now = await readWorld(ctx, () => getGameTime(ctx, ctx.db, world.id));
  await transact(ctx, async (tx) => {
    const [battle] = await tx
      .select({ status: battles.status })
      .from(battles)
      .where(and(eq(battles.id, battleId), eq(battles.worldId, world.id)));
    if (!battle) throw battleNotFound();
    if (battle.status !== 'completed') {
      throw new AppError(409, 'BATTLE_NOT_OVER', 'This battle is not over yet.');
    }
    await tx
      .insert(honoredGraves)
      .values({ playerId, battleId, honoredAt: new Date(now) })
      .onConflictDoNothing();
    await publishToPlayer(tx, playerId, 'player.grave.honored', { battleId });
  });
}

async function loadHonored(
  db: DbExecutor,
  playerId: string,
  battleIds: readonly string[],
): Promise<Set<string>> {
  if (battleIds.length === 0) return new Set();
  const rows = await db
    .select({ battleId: honoredGraves.battleId })
    .from(honoredGraves)
    .where(
      and(eq(honoredGraves.playerId, playerId), inArray(honoredGraves.battleId, [...battleIds])),
    );
  return new Set(rows.map((r) => r.battleId));
}

/** Also of armies that no longer exist. */
async function loadNames(db: DbExecutor, participants: readonly BattleParticipantRow[]) {
  type Names = Pick<BattleArmy, 'name' | 'ownerName' | 'ownerColour'>;
  if (participants.length === 0) return new Map<string, Names>();
  const rows = await db
    .select({
      id: armies.id,
      name: armies.name,
      ownerColour: players.colour,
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
    rows.map(({ id, name, ownerColour, username, displayName }): [string, Names] => [
      id,
      { name, ownerColour, ownerName: displayName ?? username },
    ]),
  );
}
