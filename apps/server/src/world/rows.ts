import { getTableColumns, getTableName, is, SQL } from 'drizzle-orm';
import { getTableConfig, type PgColumn, type PgTable } from 'drizzle-orm/pg-core';

/**
 * What the memory has to know about a table of the database to make rows for it
 * that are exactly what the database would have made (spec 4.4).
 */

export type Row = Readonly<Record<string, unknown>>;

export interface TableShape {
  name: string;
  columns: readonly { key: string; name: string; sqlType: string; isJson: boolean }[];
  /** The columns that say which row it is. */
  keys: readonly string[];
  complete(values: Row, newId: (table: string) => string): Row;
}

const shapes = new Map<PgTable, TableShape>();

export function shapeOf(table: PgTable): TableShape {
  let shape = shapes.get(table);
  if (!shape) {
    shape = describe(table);
    shapes.set(table, shape);
  }
  return shape;
}

function describe(table: PgTable): TableShape {
  const name = getTableName(table);
  const entries = Object.entries(getTableColumns(table)) as [string, PgColumn][];
  const columns = entries.map(([key, column]) => ({
    key,
    name: column.name,
    sqlType: column.getSQLType(),
    isJson: column.getSQLType().startsWith('json'),
  }));
  const together = new Set(
    getTableConfig(table).primaryKeys.flatMap((p) => p.columns.map((c) => c.name)),
  );
  const keys = entries.filter(([, c]) => c.primary || together.has(c.name)).map(([key]) => key);
  if (keys.length === 0) throw new Error(`Table ${name} has no key`);
  return {
    name,
    columns,
    keys,
    complete(values, newId) {
      const row: Record<string, unknown> = {};
      for (const [key, column] of entries) {
        const value = values[key] ?? defaultOf(name, key, column, values[key], newId);
        row[key] = column.getSQLType().startsWith('json') ? inStoredOrder(value) : value;
      }
      return row;
    },
  };
}

function defaultOf(
  table: string,
  key: string,
  column: PgColumn,
  given: unknown,
  newId: (table: string) => string,
): unknown {
  if (given === null || column.default === undefined) {
    if (column.notNull) throw new Error(`A row of ${table} needs "${key}"`);
    return null;
  }
  if (!is(column.default, SQL)) return column.default;
  if (column.dataType === 'date') {
    const isEpoch = JSON.stringify(column.default.queryChunks).includes('epoch');
    if (isEpoch) return new Date(0);
    // When it was written down. No rule looks at it.
    // eslint-disable-next-line no-restricted-syntax
    return new Date();
  }
  return newId(table);
}

/**
 * The database keeps the keys of a JSON object in an order of its own. The memory
 * does the same, so that going through them gives the same after a restart.
 */
export function inStoredOrder(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inStoredOrder);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, inner]) => inner !== undefined)
      .sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
      .map(([key, inner]) => [key, inStoredOrder(inner)]),
  );
}
