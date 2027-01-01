import { isDeepStrictEqual } from 'node:util';
import { and, eq, gt, inArray, isNotNull, or } from 'drizzle-orm';
import {
  armies,
  assetAccounts,
  assetBalances,
  assetInstances,
  bankAccounts,
  battleParticipants,
  battles,
  buildings,
  convoys,
  gameClockPoints,
  gameClocks,
  playerAbsences,
  playerResearch,
  players,
  playerSettings,
  productionJobs,
  tileResourceDeposits,
  tradeOffers,
  worlds,
  worldTiles,
  type BuildingRow,
  type Database,
  type DbExecutor,
  type Transaction,
} from '@vanguard/db';
import type { BuildingRecord } from '../buildings/records';
import { MemoryTable } from './tables';

/**
 * The world in the memory of the server (spec 4.4).
 *
 * It holds the same rows as the database: everything that commands and events
 * look at again and again. History stays in the database alone. Every change is
 * written there first, and what the database made of it is then kept here (see
 * `remember`), so the two cannot drift apart. Only a turn can change it, and only
 * a turn can read it, so nobody sees a change that may still be taken back.
 */

/** The tables that are kept in memory. Whatever writes to one of them must use `remember`. */
type Mirrored =
  | typeof worlds
  | typeof gameClocks
  | typeof gameClockPoints
  | typeof playerAbsences
  | typeof buildings
  | typeof productionJobs
  | typeof playerResearch
  | typeof armies
  | typeof battles
  | typeof battleParticipants
  | typeof convoys
  | typeof assetAccounts
  | typeof assetBalances
  | typeof assetInstances
  | typeof bankAccounts
  | typeof tradeOffers;

/** Who a player is to others. This never changes. */
export interface KnownPlayer {
  id: string;
  name: string;
  colour: number;
}

interface KnownDeposit {
  id: number;
  x: number;
  y: number;
  resourceId: string;
  abundanceGradeId: string;
}

/** Accounts that are looked up by what they are. Others belong to a building, army, convoy or offer. */
const KNOWN_ACCOUNTS = ['PLAYER', 'SYSTEM', 'MARKET', 'BANK'] as const;

export class WorldMemory {
  private loaded = false;
  private timesForgotten = 0;
  /** How to take back what the running turn has changed, oldest first. Null between turns. */
  private changes: (() => void)[] | null = null;

  private readonly onChange = (undo: () => void): void => {
    if (!this.loaded) return; // The loading itself.
    if (!this.changes) throw new Error('The world can only change in a turn');
    this.changes.push(undo);
  };

  private readonly table = <Row extends object, Index extends string = never>(
    keyOf: (row: Row) => string,
    indexes?: Record<Index, (row: Row) => string | null>,
    keeps?: (row: Row) => boolean,
  ) =>
    new MemoryTable<Row, Index>({
      keyOf,
      onChange: this.onChange,
      ...(indexes && { indexes }),
      ...(keeps && { keeps }),
    });

  readonly players = this.table((p: KnownPlayer) => p.id);
  readonly deposits = this.table((d: KnownDeposit) => String(d.id));

  readonly worlds = this.table((w: typeof worlds.$inferSelect) => w.id);
  readonly clocks = this.table((c: typeof gameClocks.$inferSelect) => c.worldId);
  readonly clockPoints = this.table((p: typeof gameClockPoints.$inferSelect) => String(p.id), {
    world: (p) => p.worldId,
  });
  readonly absences = this.table(
    (a: typeof playerAbsences.$inferSelect) => absenceKey(a.worldId, a.playerId),
    { world: (a) => a.worldId },
  );

  /** Destroyed ones as well, because they count for what a player gets for free. */
  readonly buildings = this.table((b: BuildingRecord) => b.id, {
    world: (b) => b.worldId,
    owner: (b) => b.ownerPlayerId,
    account: (b) => b.inventoryAccountId,
  });
  /** Those in progress, of which a building has at most one. */
  readonly jobs = this.table(
    (j: typeof productionJobs.$inferSelect) => j.id,
    { building: (j) => j.buildingId },
    (j) => j.status === 'in_progress',
  );
  readonly research = this.table((r: typeof playerResearch.$inferSelect) => r.id, {
    player: (r) => r.playerId,
  });

  readonly armies = this.table(
    (a: typeof armies.$inferSelect) => a.id,
    { world: (a) => a.worldId },
    (a) => a.status === 'active',
  );
  /** Those going on, and those whose victors still stand side by side. */
  readonly battles = this.table((b: typeof battles.$inferSelect) => b.id, {
    world: (b) => b.worldId,
  });
  readonly participants = this.table(
    (p: typeof battleParticipants.$inferSelect) => `${p.battleId}:${p.armyId}`,
    { battle: (p) => p.battleId },
  );
  readonly convoys = this.table(
    (c: typeof convoys.$inferSelect) => c.id,
    { world: (c) => c.worldId, destination: (c) => c.toBuildingId },
    (c) => c.status === 'travelling',
  );

  readonly accounts = this.table(
    (a: typeof assetAccounts.$inferSelect) => a.id,
    {
      player: (a) => a.ownerPlayerId,
      system: (a) => a.systemKey,
      market: (a) => (a.accountType === 'MARKET' ? a.worldId : null),
    },
    (a) => (KNOWN_ACCOUNTS as readonly string[]).includes(a.accountType),
  );
  /** What is in every account, of whatever kind. */
  readonly balances = this.table(
    (b: typeof assetBalances.$inferSelect) => `${b.accountId}:${b.assetDefinitionId}`,
    { account: (b) => b.accountId },
    (b) => b.quantity > 0,
  );
  readonly instances = this.table(
    (i: typeof assetInstances.$inferSelect) => i.id,
    { account: (i) => i.accountId },
    (i) => i.status === 'active',
  );
  /** Closed ones as well. */
  readonly bankAccounts = this.table((a: typeof bankAccounts.$inferSelect) => a.accountId, {
    player: (a) => a.playerId,
    bank: (a) => a.bankBuildingId,
  });

  /** Open ones, for when they expire. What is in them is only in the database. */
  readonly offers = this.table(
    (o: typeof tradeOffers.$inferSelect) => o.id,
    { world: (o) => o.worldId },
    (o) => o.status === 'open',
  );

  /**
   * When something happens next to the armies of a world, by its id (game time,
   * ms; null for never). Worked out from the rest, and true until anything changes.
   */
  readonly militaryMoments = new Map<string, number | null>();

  private readonly putters = new Map<Mirrored, (row: never) => void>([
    [worlds, (row) => this.worlds.put(row)],
    [gameClocks, (row) => this.clocks.put(row)],
    [gameClockPoints, (row) => this.clockPoints.put(row)],
    [playerAbsences, (row) => this.absences.put(row)],
    [buildings, (row) => this.buildings.put(this.describe(row))],
    [productionJobs, (row) => this.jobs.put(row)],
    [playerResearch, (row) => this.research.put(row)],
    [armies, (row) => this.armies.put(row)],
    [battles, (row) => this.battles.put(row)],
    [battleParticipants, (row) => this.participants.put(row)],
    [convoys, (row) => this.convoys.put(row)],
    [assetAccounts, (row) => this.accounts.put(row)],
    [assetBalances, (row) => this.balances.put(row)],
    [assetInstances, (row) => this.instances.put(row)],
    [bankAccounts, (row) => this.bankAccounts.put(row)],
    [tradeOffers, (row) => this.offers.put(row)],
  ]);

  put<T extends Mirrored>(table: T, rows: readonly T['$inferSelect'][]): void {
    const put = this.putters.get(table);
    if (!put) throw new Error('This table is not kept in memory');
    for (const row of rows) put(row as never);
  }

  /** The player behind something in the world. */
  player(id: string): KnownPlayer {
    const player = this.players.get(id);
    if (!player) throw new Error(`Player ${id} is not in the world`);
    return player;
  }

  private describe(row: BuildingRow): BuildingRecord {
    const { name, colour } = this.player(row.ownerPlayerId);
    const at = this.deposits.get(row.depositId === null ? null : String(row.depositId));
    const { x, y, resourceId, abundanceGradeId } = at ?? {};
    return {
      ...row,
      ownerName: name,
      ownerColour: colour,
      deposit: at ? ({ x, y, resourceId, abundanceGradeId } as BuildingRecord['deposit']) : null,
    };
  }

  /** Reads everything from the database, unless it is here already. */
  async load(db: Database): Promise<void> {
    while (!this.loaded) {
      const { timesForgotten } = this;
      this.clear();
      // One moment for all the tables.
      await db.transaction((tx) => this.read(tx), {
        isolationLevel: 'repeatable read',
        accessMode: 'read only',
      });
      // If not, the world may have changed since that moment.
      this.loaded = timesForgotten === this.timesForgotten;
    }
  }

  private async read(tx: Transaction): Promise<void> {
    (await readPlayers(tx)).forEach((p) => this.players.put(p));
    const deposits = await tx
      .select({
        id: tileResourceDeposits.id,
        x: worldTiles.x,
        y: worldTiles.y,
        resourceId: tileResourceDeposits.resourceId,
        abundanceGradeId: tileResourceDeposits.abundanceGradeId,
      })
      .from(tileResourceDeposits)
      .innerJoin(worldTiles, eq(worldTiles.id, tileResourceDeposits.tileId));
    deposits.forEach((d) => this.deposits.put(d));

    this.put(worlds, await tx.select().from(worlds));
    this.put(gameClocks, await tx.select().from(gameClocks));
    this.put(gameClockPoints, await tx.select().from(gameClockPoints));
    this.put(playerAbsences, await tx.select().from(playerAbsences));
    this.put(buildings, await tx.select().from(buildings));
    this.put(
      productionJobs,
      await tx.select().from(productionJobs).where(eq(productionJobs.status, 'in_progress')),
    );
    this.put(playerResearch, await tx.select().from(playerResearch));
    this.put(armies, await tx.select().from(armies).where(eq(armies.status, 'active')));
    this.put(convoys, await tx.select().from(convoys).where(eq(convoys.status, 'travelling')));

    const victories = tx
      .select({ id: armies.victoryBattleId })
      .from(armies)
      .where(and(eq(armies.status, 'active'), isNotNull(armies.victoryBattleId)));
    this.put(
      battles,
      await tx
        .select()
        .from(battles)
        .where(or(eq(battles.status, 'active'), inArray(battles.id, victories))),
    );
    const battleIds = this.battles.keys();
    if (battleIds.length > 0) {
      const inThose = inArray(battleParticipants.battleId, battleIds);
      this.put(battleParticipants, await tx.select().from(battleParticipants).where(inThose));
    }

    this.put(
      assetAccounts,
      await tx
        .select()
        .from(assetAccounts)
        .where(inArray(assetAccounts.accountType, [...KNOWN_ACCOUNTS])),
    );
    this.put(
      assetBalances,
      await tx.select().from(assetBalances).where(gt(assetBalances.quantity, 0)),
    );
    this.put(
      assetInstances,
      await tx.select().from(assetInstances).where(eq(assetInstances.status, 'active')),
    );
    this.put(bankAccounts, await tx.select().from(bankAccounts));
    this.put(
      tradeOffers,
      await tx.select().from(tradeOffers).where(eq(tradeOffers.status, 'open')),
    );
  }

  /** Drops everything, so that the next turn reads it again. For when it may be wrong. */
  forget(): void {
    this.timesForgotten++;
    this.loaded = false;
    this.changes = null;
    this.militaryMoments.clear();
  }

  begin(): void {
    this.militaryMoments.clear();
    this.changes = [];
  }

  /** The turn was refused: everything is as it was before. */
  undo(): void {
    const changes = this.changes ?? [];
    this.changes = null;
    this.militaryMoments.clear();
    for (const undo of changes.reverse()) undo();
  }

  /** The turn is done, and the database has it. */
  settle(): void {
    this.dropOldBattles();
    this.changes = null;
  }

  /** A battle that is over matters only while its victors still stand side by side. */
  private dropOldBattles(): void {
    if (this.battles.size === 0) return;
    const remembered = new Set(this.armies.all().map((a) => a.victoryBattleId));
    for (const { id, status } of this.battles.all()) {
      if (status === 'active' || remembered.has(id)) continue;
      for (const p of this.participants.by('battle', id)) this.participants.remove(keyOfFighter(p));
      this.battles.remove(id);
    }
  }

  private tables(): [name: string, table: MemoryTable<object, string>][] {
    return Object.entries(this).filter(
      (entry): entry is [string, MemoryTable<object, string>] => entry[1] instanceof MemoryTable,
    );
  }

  private clear(): void {
    for (const [, table] of this.tables()) table.clear();
  }

  /** Compares it with the database, between turns. Returns a description of every difference. */
  async compare(db: Database): Promise<string[]> {
    await this.load(db);
    const stored = new WorldMemory();
    await stored.load(db);
    const expected = new Map(stored.tables());
    return this.tables().flatMap(([name, table]) => {
      const other = expected.get(name)!;
      return [...new Set([...table.keys(), ...other.keys()])].flatMap((key) => {
        const [here, there] = [table.get(key), other.get(key)];
        // Somebody who has just registered is not in the world yet.
        if (name === 'players' && !here) return [];
        if (!here) return [`${name} ${key} is missing in memory`];
        if (!there) return [`${name} ${key} is not in the database`];
        if (isDeepStrictEqual(here, there)) return [];
        const columns = Object.keys({ ...here, ...there }).filter(
          (c) => !isDeepStrictEqual(here[c as never], there[c as never]),
        );
        const values = columns.map(
          (c) =>
            `${c} ${JSON.stringify(here[c as never])} instead of ${JSON.stringify(there[c as never])}`,
        );
        return [`${name} ${key} has ${values.join(', ')}`];
      });
    });
  }
}

const keyOfFighter = (p: { battleId: string; armyId: string }) => `${p.battleId}:${p.armyId}`;

export const absenceKey = (worldId: string, playerId: string) => `${worldId}:${playerId}`;

async function readPlayers(db: DbExecutor, id?: string): Promise<KnownPlayer[]> {
  const rows = await db
    .select({
      id: players.id,
      username: players.username,
      displayName: playerSettings.displayName,
      colour: players.colour,
    })
    .from(players)
    .leftJoin(playerSettings, eq(playerSettings.playerId, players.id))
    .where(id ? eq(players.id, id) : undefined);
  return rows.map((r) => ({ id: r.id, name: r.displayName ?? r.username, colour: r.colour }));
}

/** The memory behind each open transaction, and behind the database for what is read in a turn. */
const memories = new WeakMap<DbExecutor, () => WorldMemory>();

/** From now on, whoever has `db` finds this memory with it. */
export function attachMemory(db: DbExecutor, memory: () => WorldMemory): void {
  memories.set(db, memory);
}

/** The world as it is in this transaction. */
export function memoryOf(db: DbExecutor): WorldMemory {
  const memory = memories.get(db);
  if (!memory)
    throw new Error('The world can only be read in a turn: see `inTurn` and `readWorld`');
  return memory();
}

/**
 * Keeps what a statement has written. Every insert and update of a table that is
 * in memory goes through this:
 *
 *   await remember(tx, buildings, tx.update(buildings).set(...).where(...).returning());
 *
 * Tools that prepare a world while no server is running have no memory to keep.
 */
export async function remember<T extends Mirrored>(
  tx: Transaction,
  table: T,
  written: PromiseLike<T['$inferSelect'][]>,
): Promise<T['$inferSelect'][]> {
  const rows = await written;
  memories.get(tx)?.().put(table, rows);
  return rows;
}

/** A player enters the world, and will be known there from now on. */
export async function meetPlayer(tx: Transaction, playerId: string): Promise<void> {
  const memory = memoryOf(tx);
  (await readPlayers(tx, playerId)).forEach((p) => memory.players.put(p));
}
