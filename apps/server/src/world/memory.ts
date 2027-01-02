import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { and, eq, gt, inArray, isNotNull, or } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import {
  armies,
  assetAccounts,
  assetBalances,
  assetDefinitions,
  assetInstances,
  bankAccounts,
  battleParticipants,
  battles,
  buildings,
  convoySchedules,
  convoys,
  gameClockPoints,
  gameClocks,
  payingChoices,
  playerAbsences,
  playerResearch,
  players,
  playerSettings,
  productionJobs,
  tileResourceDeposits,
  tradeOffers,
  tradeOrders,
  worlds,
  worldTiles,
  type BuildingRow,
  type Database,
  type DbExecutor,
  type Transaction,
} from '@vanguard/db';
import type { BuildingRecord } from '../buildings/records';
import { inStoredOrder, shapeOf, type Row } from './rows';
import { writeChanges, type HistoryLine } from './saving';
import { MemoryTable } from './tables';

/**
 * The world in the memory of the server (spec 4.4).
 *
 * It holds the same rows as the database: everything that commands and events
 * look at again and again. History stays in the database alone. Changes happen
 * here (see `addRow` and `changeRow`), and the database gets them together when
 * the turn saves. Only a turn can change it, and only a turn can read it, so
 * nobody sees a change that may still be taken back.
 */

/** The tables that are kept in memory. Change them with `addRow` and `changeRow`. */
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
  | typeof convoySchedules
  | typeof convoys
  | typeof assetAccounts
  | typeof assetBalances
  | typeof assetInstances
  | typeof bankAccounts
  | typeof payingChoices
  | typeof tradeOffers
  | typeof tradeOrders;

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
  /** The ids of everything that is money. */
  readonly currencies = new Set<string>();
  /** Lines of history that wait to be saved with the rest. */
  private history: HistoryLine[] = [];
  /** Names a new row. A tool that repeats what happened can give its own. */
  newId: (table: string) => string = () => randomUUID();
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
    (a: typeof playerAbsences.$inferSelect) => inWorld(a.worldId, a.playerId),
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
    { world: (a) => a.worldId, account: (a) => a.inventoryAccountId },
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
  readonly schedules = this.table((s: typeof convoySchedules.$inferSelect) => s.id, {
    world: (s) => s.worldId,
    owner: (s) => s.ownerPlayerId,
    escort: (s) => s.escortArmyId,
  });
  readonly convoys = this.table(
    (c: typeof convoys.$inferSelect) => c.id,
    {
      world: (c) => c.worldId,
      destination: (c) => c.toBuildingId,
      account: (c) => c.inventoryAccountId,
    },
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

  readonly payingChoices = this.table((c: typeof payingChoices.$inferSelect) =>
    inWorld(c.worldId, c.playerId),
  );

  /** Open ones, for when they expire. What is in them is only in the database. */
  readonly offers = this.table(
    (o: typeof tradeOffers.$inferSelect) => o.id,
    { world: (o) => o.worldId, account: (o) => o.escrowAccountId },
    (o) => o.status === 'open',
  );

  readonly tradeOrders = this.table((o: typeof tradeOrders.$inferSelect) => o.id, {
    world: (o) => o.worldId,
    owner: (o) => o.ownerPlayerId,
    building: (o) => o.buildingId,
  });

  /**
   * When something happens next to the armies of a world, by its id (game time,
   * ms; null for never). Worked out from the rest, and true until anything changes.
   */
  readonly militaryMoments = new Map<string, number | null>();

  /** In the order in which they are saved: each after those that it refers to. */
  private readonly byTable = new Map<Mirrored, MemoryTable<object, string>>(
    (
      [
        [worlds, this.worlds],
        [gameClocks, this.clocks],
        [gameClockPoints, this.clockPoints],
        [playerAbsences, this.absences],
        [assetAccounts, this.accounts],
        [assetInstances, this.instances],
        [buildings, this.buildings],
        [bankAccounts, this.bankAccounts],
        [payingChoices, this.payingChoices],
        [assetBalances, this.balances],
        [productionJobs, this.jobs],
        [playerResearch, this.research],
        [battles, this.battles],
        [battleParticipants, this.participants],
        [armies, this.armies],
        [tradeOrders, this.tradeOrders],
        [tradeOffers, this.offers],
        [convoySchedules, this.schedules],
        [convoys, this.convoys],
      ] as const
    ).map(([table, rows]) => [table, rows as unknown as MemoryTable<object, string>]),
  );

  private rowsOf(table: Mirrored): MemoryTable<object, string> {
    const rows = this.byTable.get(table);
    if (!rows) throw new Error('This table is not kept in memory');
    return rows;
  }

  private known = (table: Mirrored, row: object): object =>
    table === buildings ? this.describe(row as BuildingRow) : row;

  /** Keeps rows that the database has. */
  put<T extends Mirrored>(table: T, rows: readonly T['$inferSelect'][]): void {
    const kept = this.rowsOf(table);
    for (const row of rows) kept.put(this.known(table, row));
  }

  /** Adds a row that the database will get when this is saved. */
  add<T extends Mirrored>(table: T, values: T['$inferInsert']): T['$inferSelect'] {
    const row = shapeOf(table).complete(values as Row, this.newId);
    this.rowsOf(table).write(this.known(table, row));
    return row as T['$inferSelect'];
  }

  change<T extends Mirrored>(
    table: T,
    key: string,
    set: Partial<T['$inferInsert']>,
  ): T['$inferSelect'] {
    const rows = this.rowsOf(table);
    const before = rows.get(key);
    const { name, columns } = shapeOf(table);
    if (!before) throw new Error(`There is no row ${key} of ${name} to change`);
    const given = Object.entries(set).filter(([, value]) => value !== undefined);
    const isJson = new Set(columns.filter((c) => c.isJson).map((c) => c.key));
    const values = given.map(([k, v]) => [k, isJson.has(k) ? inStoredOrder(v) : v] as const);
    const row = { ...before, ...Object.fromEntries(values) };
    rows.write(this.known(table, row));
    return row as T['$inferSelect'];
  }

  erase(table: Mirrored, key: string): void {
    this.rowsOf(table).erase(key);
  }

  /** Keeps a line of history until the rest is saved. It is not in memory. */
  write(line: HistoryLine): void {
    const { history } = this;
    const { length } = history;
    this.onChange(() => (history.length = length));
    history.push(line);
  }

  /** Whether the database lacks anything. */
  get hasUnsaved(): boolean {
    if (!this.loaded) return false; // Nobody knows what it would be.
    return this.history.length > 0 || [...this.byTable.values()].some((t) => t.hasUnsaved);
  }

  /** Writes everything to the database that it does not have yet. */
  async save(tx: Transaction): Promise<void> {
    if (!this.hasUnsaved) return;
    const { history } = this;
    this.onChange(() => (this.history = history));
    this.history = [];
    const tables = [...this.byTable].map(([table, rows]) => ({
      table,
      rows: rows.takeUnsaved() as { stored: Row | undefined; row: Row | undefined }[],
      // An account that had been emptied has a row with nothing in it.
      mayExist: table === assetBalances,
    }));
    await writeChanges(tx, tables, history);
  }

  /** The player behind something in the world. */
  player(id: string): KnownPlayer {
    const player = this.players.get(id);
    if (!player) throw new Error(`Player ${id} is not in the world`);
    return player;
  }

  /**
   * Who has what is in an account: a player, or the world itself if it is nobody.
   * Null for a SYSTEM account, which has nothing.
   */
  holderOf(accountId: string): string | null {
    const known = this.accounts.get(accountId);
    if (known)
      return known.accountType === 'SYSTEM' ? null : (known.ownerPlayerId ?? known.worldId);
    const [building] = this.buildings.by('account', accountId);
    const [carrier] = [
      ...this.armies.by('account', accountId),
      ...this.convoys.by('account', accountId),
    ];
    const [offer] = this.offers.by('account', accountId);
    const holder = building?.ownerPlayerId ?? carrier?.ownerPlayerId ?? offer?.sellerPlayerId;
    if (!holder) throw new Error(`Account ${accountId} belongs to nothing`);
    return holder;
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
    const money = await tx
      .select({ id: assetDefinitions.id })
      .from(assetDefinitions)
      .where(eq(assetDefinitions.category, 'currency'));
    money.forEach(({ id }) => this.currencies.add(id));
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
    this.put(tradeOrders, await tx.select().from(tradeOrders));
    this.put(armies, await tx.select().from(armies).where(eq(armies.status, 'active')));
    this.put(convoySchedules, await tx.select().from(convoySchedules));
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
    this.put(payingChoices, await tx.select().from(payingChoices));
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
    this.history = [];
    this.currencies.clear();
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

/** The key of what there is once for each player in a world. */
export const inWorld = (worldId: string, playerId: string) => `${worldId}:${playerId}`;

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
 * Adds something to the world. What is left out gets the default of its column.
 * Returns the whole row.
 */
export const addRow = <T extends Mirrored>(tx: Transaction, table: T, values: T['$inferInsert']) =>
  memoryOf(tx).add(table, values);

/** Deletes something for good, also from the database. */
export const deleteRow = (tx: Transaction, table: Mirrored, key: string): void =>
  memoryOf(tx).erase(table, key);

/**
 * Changes something in the world that is there. Returns the whole row as it is now.
 *
 *   changeRow(tx, buildings, building.id, { defensive: true });
 */
export const changeRow = <T extends Mirrored>(
  tx: Transaction,
  table: T,
  key: string,
  set: Partial<T['$inferInsert']>,
) => memoryOf(tx).change(table, key, set);

/** Writes a line of history, which the memory does not keep. */
export const addHistory = <T extends PgTable>(
  tx: Transaction,
  table: T,
  values: T['$inferInsert'],
) => memoryOf(tx).write({ table, values: values as Row });

/**
 * Writes everything so far to the database, within the transaction of the turn.
 * A turn ends with this. It is only needed before a statement that reads or refers
 * to what the turn has changed.
 */
export const saveChanges = (tx: Transaction): Promise<void> => memoryOf(tx).save(tx);

/**
 * Keeps what a statement has written. Only for what prepares a world and its
 * clock, also in tools that run without a server and have no memory to keep.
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
