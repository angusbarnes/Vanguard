/**
 * Double-entry journal rules (spec 9.5).
 *
 * A transaction is a list of entries. Fungible entries change a quantity;
 * unique entries (`instanceId` set) move one asset instance. Every
 * transaction must balance, so value can only enter or leave the game through
 * an explicit SYSTEM account.
 */
export interface JournalEntry {
  accountId: string;
  assetId: string;
  delta: number;
  instanceId?: string;
}

export interface InstanceMove {
  instanceId: string;
  from: string;
  to: string;
}

export class JournalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JournalError';
  }
}

/** Throws a JournalError unless the entries form a valid, balanced transaction. */
export function validateJournal(entries: readonly JournalEntry[]): void {
  if (entries.length === 0) throw new JournalError('A transaction needs at least one entry');

  const totals = new Map<string, number>();
  const instanceSides = new Map<string, number[]>();
  for (const e of entries) {
    if (!Number.isSafeInteger(e.delta) || e.delta === 0) {
      throw new JournalError(`Invalid quantity ${e.delta} of ${e.assetId}`);
    }
    if (e.instanceId !== undefined) {
      const key = `${e.assetId}/${e.instanceId}`;
      instanceSides.set(key, [...(instanceSides.get(key) ?? []), e.delta]);
    } else {
      totals.set(e.assetId, (totals.get(e.assetId) ?? 0) + e.delta);
    }
  }
  for (const [assetId, total] of totals) {
    if (total !== 0) throw new JournalError(`Entries for ${assetId} sum to ${total}, not zero`);
  }
  for (const [key, deltas] of instanceSides) {
    if (deltas.length !== 2 || !deltas.includes(1) || !deltas.includes(-1)) {
      throw new JournalError(`Unique asset ${key} must move from exactly one account to another`);
    }
  }
}

/**
 * Net fungible change per account and asset, sorted by account then asset.
 * The fixed order means concurrent transactions lock balance rows in the same
 * sequence and cannot deadlock.
 */
export function netBalanceChanges(entries: readonly JournalEntry[]): JournalEntry[] {
  const net = new Map<string, JournalEntry>();
  for (const e of entries) {
    if (e.instanceId !== undefined) continue;
    const key = `${e.accountId}/${e.assetId}`;
    const existing = net.get(key);
    if (existing) existing.delta += e.delta;
    else net.set(key, { accountId: e.accountId, assetId: e.assetId, delta: e.delta });
  }
  return [...net.entries()]
    .filter(([, e]) => e.delta !== 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, e]) => e);
}

/** The instance movements in a validated journal. */
export function instanceMoves(entries: readonly JournalEntry[]): InstanceMove[] {
  const moves = new Map<string, InstanceMove>();
  for (const e of entries) {
    if (e.instanceId === undefined) continue;
    const move = moves.get(e.instanceId) ?? { instanceId: e.instanceId, from: '', to: '' };
    if (e.delta < 0) move.from = e.accountId;
    else move.to = e.accountId;
    moves.set(e.instanceId, move);
  }
  return [...moves.values()];
}

/** Entries moving fungible amounts from one account to another. */
export function transferEntries(
  from: string,
  to: string,
  assets: Readonly<Record<string, number>>,
): JournalEntry[] {
  return Object.entries(assets).flatMap(([assetId, quantity]) =>
    quantity === 0
      ? []
      : [
          { accountId: from, assetId, delta: -quantity },
          { accountId: to, assetId, delta: quantity },
        ],
  );
}

/** Entries moving one unique asset from one account to another. */
export function instanceTransferEntries(
  from: string,
  to: string,
  assetId: string,
  instanceId: string,
): JournalEntry[] {
  return [
    { accountId: from, assetId, instanceId, delta: -1 },
    { accountId: to, assetId, instanceId, delta: 1 },
  ];
}
