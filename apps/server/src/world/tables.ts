/**
 * Rows of one database table, kept in memory (spec 4.4). They are found by key,
 * or by the value of an index. Rows never change: a change puts a new row in the
 * place of the old one. They are frozen, so nobody can change one by accident.
 */
export class MemoryTable<Row extends object, Index extends string = never> {
  private readonly rows = new Map<string, Row>();
  private readonly groups: Map<Index, Map<string, Map<string, Row>>>;
  /** What the database does not have yet, in the order of the last change of each. */
  private unsaved = new Map<string, { stored: Row | undefined; row: Row | undefined }>();

  constructor(
    private readonly options: {
      keyOf: (row: Row) => string;
      indexes?: Record<Index, (row: Row) => string | null>;
      /** What is not worth remembering, such as an army that is no more. */
      keeps?: (row: Row) => boolean;
      /** Told how to take back each change. */
      onChange: (undo: () => void) => void;
    },
  ) {
    const names = Object.keys(options.indexes ?? {}) as Index[];
    this.groups = new Map(names.map((name) => [name, new Map<string, Map<string, Row>>()]));
  }

  get size(): number {
    return this.rows.size;
  }

  get(key: string | null): Row | undefined {
    return key === null ? undefined : this.rows.get(key);
  }

  all(): Row[] {
    return [...this.rows.values()];
  }

  keys(): string[] {
    return [...this.rows.keys()];
  }

  /** All rows with a value in an index. */
  by(index: Index, value: string): Row[] {
    return [...(this.groups.get(index)?.get(value)?.values() ?? [])];
  }

  /** Adds a row that the database has, or replaces the one with the same key. */
  put(row: Row): void {
    const key = this.options.keyOf(row);
    // It may lack what has changed here since.
    if (this.unsaved.has(key)) throw new Error(`Row ${key} has changes that are not saved`);
    this.change(key, this.kept(row));
  }

  /** The same for a row that the database gets later. */
  write(row: Row): void {
    const key = this.options.keyOf(row);
    this.markUnsaved(key, freeze(row));
    this.change(key, this.kept(row));
  }

  /** Forgets a row, which stays in the database. */
  remove(key: string): void {
    this.change(key, undefined);
  }

  /** Deletes a row, also from the database. */
  erase(key: string): void {
    if (!this.rows.has(key)) return;
    this.markUnsaved(key, undefined);
    this.change(key, undefined);
  }

  get hasUnsaved(): boolean {
    return this.unsaved.size > 0;
  }

  /** What the database must be told. From now on this counts as saved. */
  takeUnsaved(): { stored: Row | undefined; row: Row | undefined }[] {
    const taken = this.unsaved;
    if (taken.size === 0) return [];
    this.options.onChange(() => (this.unsaved = taken));
    this.unsaved = new Map();
    return [...taken.values()];
  }

  private kept = (row: Row) => (this.options.keeps?.(row) === false ? undefined : freeze(row));

  private markUnsaved(key: string, row: Row | undefined): void {
    const before = this.unsaved.get(key);
    this.options.onChange(() => {
      if (before) this.unsaved.set(key, before);
      else this.unsaved.delete(key);
    });
    const stored = before ? before.stored : this.rows.get(key);
    this.unsaved.delete(key); // So that it comes last.
    if (stored || row) this.unsaved.set(key, { stored, row });
  }

  clear(): void {
    this.rows.clear();
    this.unsaved.clear();
    for (const group of this.groups.values()) group.clear();
  }

  private change(key: string, after: Row | undefined): void {
    const before = this.rows.get(key);
    if (!before && !after) return;
    this.options.onChange(() => this.replace(key, before));
    this.replace(key, after);
  }

  private replace(key: string, after: Row | undefined): void {
    const before = this.rows.get(key);
    if (after) this.rows.set(key, after);
    else this.rows.delete(key);
    for (const [index, group] of this.groups) {
      const valueOf = this.options.indexes![index];
      const from = before ? valueOf(before) : null;
      const to = after ? valueOf(after) : null;
      if (from !== null && from !== to) {
        const members = group.get(from);
        members?.delete(key);
        if (members?.size === 0) group.delete(from);
      }
      if (to !== null && after) {
        const members = group.get(to) ?? new Map<string, Row>();
        members.set(key, after);
        group.set(to, members);
      }
    }
  }
}

/** With everything inside it, except dates, which cannot be frozen. */
function freeze<T extends object>(value: T): T {
  if (Object.isFrozen(value)) return value;
  for (const inner of Object.values(value)) {
    if (typeof inner === 'object' && inner !== null && !(inner instanceof Date)) freeze(inner);
  }
  return Object.freeze(value);
}
