/**
 * Money in accounts (spec 9.8). Every player has an account that nobody can
 * touch, and one more in each of their banks. All amounts are whole coins.
 */

export interface Vault {
  accountId: string;
  balance: number;
  limit: number;
  /** In a bank that is damaged or under attack: nothing goes in or out. */
  frozen: boolean;
}

/**
 * The accounts that something can be paid from, the fullest first, so that few
 * are touched and the next one only pays what the one before could not.
 */
export const fullestVaults = <T extends Vault>(vaults: readonly T[]): T[] =>
  vaults.filter((v) => !v.frozen).sort((a, b) => b.balance - a.balance);

export interface Spread {
  /** What goes into each account; those that get nothing are left out. */
  placed: Map<string, number>;
  /** What fits nowhere. */
  left: number;
}

/** Fills the accounts in the order given, as far as each has room. */
export function spreadMoney(amount: number, vaults: readonly Vault[]): Spread {
  const placed = new Map<string, number>();
  let left = amount;
  for (const v of vaults) {
    const n = v.frozen ? 0 : Math.min(left, Math.max(0, v.limit - v.balance));
    if (n <= 0) continue;
    placed.set(v.accountId, n);
    left -= n;
  }
  return { placed, left };
}

/** Takes money out of the fullest account first, then the next. Frozen ones count as well. */
export function collectMoney(amount: number, vaults: readonly Vault[]): Map<string, number> {
  const taken = new Map<string, number>();
  let left = amount;
  for (const v of [...vaults].sort((a, b) => b.balance - a.balance)) {
    const n = Math.min(left, v.balance);
    if (n <= 0) continue;
    taken.set(v.accountId, n);
    left -= n;
  }
  return taken;
}

/** What a player owes the server for a day: a part of all they have, rounded down. */
export const tariffOn = (vaults: readonly Vault[], percent: number): number =>
  Math.floor((vaults.reduce((sum, v) => sum + v.balance, 0) * percent) / 100);

/**
 * What a hit on a bank shakes out of it. It follows the damage, in such a way
 * that tearing down a whole bank yields `percent` of what was in it, however many
 * hits it takes. One that guns have already damaged yields less.
 */
export function raidedMoney(
  balance: number,
  hit: { before: number; after: number; full: number },
  percent: number,
): number {
  const kept = (health: number) => 1 - (percent / 100) * (1 - health / hit.full);
  const before = kept(hit.before);
  if (before <= 0) return 0;
  return Math.min(balance, Math.max(0, Math.round(balance * (1 - kept(hit.after) / before))));
}
