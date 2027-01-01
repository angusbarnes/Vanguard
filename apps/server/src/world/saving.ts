import { isDeepStrictEqual } from 'node:util';
import { sql, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import {
  assetJournalEntries,
  assetTransactions,
  goodsFlows,
  goodsMovements,
  type Transaction,
} from '@vanguard/db';
import { shapeOf, type Row, type TableShape } from './rows';

/**
 * Writes what has changed in memory to the database (spec 4.4): every row as it
 * is now, with only the columns that differ, however often it has changed since.
 */

/** A row that differs from the database. */
export interface UnsavedRow {
  /** What the database has; undefined if it has none that the memory knows of. */
  stored: Row | undefined;
  /** Undefined if it is to be deleted. */
  row: Row | undefined;
}

export interface UnsavedTable {
  table: PgTable;
  rows: readonly UnsavedRow[];
  /** Whether the database may have a row that the memory has dropped. */
  mayExist: boolean;
}

/** What a holder of goods has got, or lost, by a type of transaction. */
export interface Flow {
  worldId: string;
  ownerId: string;
  transactionType: string;
  assetId: string;
  delta: number;
}

/** What waits to be saved besides rows of the world. */
export type HistoryLine =
  | { table: PgTable; values: Row }
  /** A transaction of the ledger, with its journal and what players may read of it. */
  | {
      transaction: typeof assetTransactions.$inferInsert;
      entries: Omit<typeof assetJournalEntries.$inferInsert, 'transactionId'>[];
      movements: Omit<typeof goodsMovements.$inferInsert, 'transactionId'>[];
    }
  /** These are added up, so they take no more room for happening more often. */
  | { flows: Flow[] };

/**
 * How much goes into one statement. The time that the database takes to receive
 * one rises steeply above 16 KB, so several small ones are far quicker (spec 18.16).
 */
const STATEMENT_CHARS = 14_000;

export async function writeChanges(
  tx: Transaction,
  tables: readonly UnsavedTable[],
  history: readonly HistoryLine[],
): Promise<void> {
  const statements: { query: SQL; expected?: number }[] = [];
  for (const { table, rows, mayExist } of tables) {
    const shape = shapeOf(table);
    const added = rows.filter((r) => !r.stored && r.row).map((r) => r.row!);
    const gone = rows.filter((r) => r.stored && !r.row).map((r) => r.stored!);
    statements.push(...deletes(shape, gone), ...updates(shape, rows));
    statements.push(...inserts(shape, added, { replace: mayExist }));
  }
  const ledger = history.flatMap((line) => ('transaction' in line ? [line] : []));
  if (ledger.length > 0) {
    const ids = await tx.execute<{ id: string }>(sql`
      select nextval(pg_get_serial_sequence('asset_transactions', 'id')) as id
      from generate_series(1, ${ledger.length})`);
    const numbered = ledger.map((line, i) => ({ ...line, id: Number(ids[i]!.id) }));
    statements.push(
      ...inserts(
        shapeOf(assetTransactions),
        numbered.map(({ id, transaction }) => ({ ...transaction, id })),
      ),
      ...inserts(
        shapeOf(assetJournalEntries),
        numbered.flatMap(({ id, entries }) => entries.map((e) => ({ ...e, transactionId: id }))),
      ),
      ...inserts(
        shapeOf(goodsMovements),
        numbered.flatMap(({ id, movements }) =>
          movements.map((m) => ({ ...m, transactionId: id })),
        ),
      ),
    );
  }
  statements.push(...addFlows(history.flatMap((line) => ('flows' in line ? line.flows : []))));
  const others = Map.groupBy(
    history.flatMap((line) => ('table' in line ? [line] : [])),
    (line) => line.table,
  );
  for (const [table, lines] of others) {
    statements.push(
      ...inserts(
        shapeOf(table),
        lines.map((l) => l.values),
      ),
    );
  }
  // They share one connection, which runs them in this order without waiting in between.
  const results = await Promise.all(statements.map(({ query }) => tx.execute(query)));
  results.forEach((result, i) => {
    const { expected } = statements[i]!;
    if (expected !== undefined && result.count !== expected) {
      throw new Error(`The database has ${result.count} of ${expected} rows that were changed`);
    }
  });
}

const name = (text: string) => sql.identifier(text);
const list = (parts: SQL[]) => sql.join(parts, sql`, `);

/** Rows as the database can read them, in pieces of a good size. */
function* pieces(
  shape: TableShape,
  keys: readonly string[],
  rows: readonly Row[],
): Generator<{ source: SQL; count: number }> {
  const columns = keys.map((key) => shape.columns.find((c) => c.key === key)!);
  const described = list(columns.map((c, i) => sql`${name(`c${i}`)} ${sql.raw(c.sqlType)}`));
  const source = (lines: string[]) =>
    sql`json_to_recordset(${`[${lines.join(',')}]`}::json) as r(${described})`;
  let lines: string[] = [];
  let size = 0;
  for (const row of rows) {
    const line = JSON.stringify(Object.fromEntries(columns.map((c, i) => [`c${i}`, row[c.key]])));
    if (size + line.length > STATEMENT_CHARS && lines.length > 0) {
      yield { source: source(lines), count: lines.length };
      [lines, size] = [[], 0];
    }
    lines.push(line);
    size += line.length + 1;
  }
  if (lines.length > 0) yield { source: source(lines), count: lines.length };
}

const from = (i: number) => sql`r.${name(`c${i}`)}`;

function* inserts(shape: TableShape, rows: readonly Row[], { replace = false } = {}) {
  // Lines of history leave out what the database fills in.
  for (const [signature, alike] of Map.groupBy(rows, (r) => keysOf(shape, r).join())) {
    const keys = signature.split(',');
    const columns = keys.map((key) => shape.columns.find((c) => c.key === key)!);
    const into = sql`insert into ${name(shape.name)} (${list(columns.map((c) => name(c.name)).map((n) => sql`${n}`))})`;
    const overriding =
      shape.keys.length === 1 && keys.includes(shape.keys[0]!) && isNumbered(shape);
    const identity = sql.raw(overriding ? 'overriding system value' : '');
    const own = columns.filter((c) => shape.keys.includes(c.key));
    const rest = columns.filter((c) => !shape.keys.includes(c.key));
    const conflict = replace
      ? sql`on conflict (${list(own.map((c) => sql`${name(c.name)}`))}) do update set ${list(
          rest.map((c) => sql`${name(c.name)} = excluded.${name(c.name)}`),
        )}`
      : sql``;
    for (const { source, count } of pieces(shape, keys, alike)) {
      yield {
        query: sql`${into} ${identity} select ${list(keys.map((_, i) => from(i)))} from ${source} ${conflict}`,
        expected: count,
      };
    }
  }
}

const keysOf = (shape: TableShape, row: Row) =>
  shape.columns.filter((c) => row[c.key] !== undefined).map((c) => c.key);

/** Whether the database gives its rows numbers, which it does not let others do without asking. */
const isNumbered = (shape: TableShape) =>
  shape.columns.find((c) => c.key === shape.keys[0])?.sqlType === 'bigint';

function* updates(shape: TableShape, rows: readonly UnsavedRow[]) {
  const changed = rows.flatMap(({ stored, row }) => {
    if (!stored || !row) return [];
    const columns = shape.columns.filter((c) => !isSame(stored[c.key], row[c.key]));
    return columns.length > 0 ? [{ row, columns }] : [];
  });
  for (const alike of Map.groupBy(changed, (c) =>
    c.columns.map(({ key }) => key).join(),
  ).values()) {
    const { columns } = alike[0]!;
    const keys = [...shape.keys, ...columns.map((c) => c.key)];
    const isIt = sql.join(
      shape.keys.map((key, i) => {
        const column = shape.columns.find((c) => c.key === key)!;
        return sql`t.${name(column.name)} = ${from(i)}`;
      }),
      sql` and `,
    );
    const set = list(columns.map((c, i) => sql`${name(c.name)} = ${from(shape.keys.length + i)}`));
    const written = alike.map((c) => c.row);
    for (const { source, count } of pieces(shape, keys, written)) {
      yield {
        query: sql`update ${name(shape.name)} t set ${set} from ${source} where ${isIt}`,
        expected: count,
      };
    }
  }
}

/** Adds what was gained and lost to the totals of today. */
function* addFlows(flows: readonly Flow[]) {
  const totals = Map.groupBy(flows, (f) =>
    [f.worldId, f.ownerId, f.transactionType, f.assetId].join(),
  );
  const sumOf = (list: readonly Flow[], sign: 1 | -1) =>
    list.reduce((sum, f) => sum + Math.max(0, sign * f.delta), 0);
  const rows = [...totals.values()].map((list) => ({
    worldId: list[0]!.worldId,
    ownerId: list[0]!.ownerId,
    transactionType: list[0]!.transactionType,
    assetDefinitionId: list[0]!.assetId,
    gained: sumOf(list, 1),
    lost: sumOf(list, -1),
  }));
  const shape = shapeOf(goodsFlows);
  const keys = Object.keys(rows[0] ?? {});
  const columns = keys.map((key) => name(shape.columns.find((c) => c.key === key)!.name));
  for (const { source } of pieces(shape, keys, rows)) {
    yield {
      query: sql`insert into goods_flows as t (day, ${list(columns.map((c) => sql`${c}`))})
        select (now() at time zone 'UTC')::date, ${list(keys.map((_, i) => from(i)))} from ${source}
        on conflict (world_id, owner_id, day, transaction_type, asset_definition_id)
        do update set gained = t.gained + excluded.gained, lost = t.lost + excluded.lost`,
    };
  }
}

function* deletes(shape: TableShape, rows: readonly Row[]) {
  const isIt = sql.join(
    shape.keys.map((key, i) => {
      const column = shape.columns.find((c) => c.key === key)!;
      return sql`t.${name(column.name)} = ${from(i)}`;
    }),
    sql` and `,
  );
  for (const { source } of pieces(shape, shape.keys, rows)) {
    yield { query: sql`delete from ${name(shape.name)} t using ${source} where ${isIt}` };
  }
}

function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  return isDeepStrictEqual(a, b);
}
