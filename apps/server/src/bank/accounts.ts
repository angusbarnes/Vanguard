import { and, asc, eq, gt, inArray, isNull, sum } from 'drizzle-orm';
import {
  armies,
  assetJournalEntries,
  assetTransactions,
  bankAccounts,
  buildings,
  type BankAccountRow,
  type DbExecutor,
  type Transaction,
} from '@vanguard/db';
import {
  collectMoney,
  distanceBetween,
  fullestVaults,
  positionAt,
  raidedMoney,
  spreadMoney,
  tileCentre,
  transferEntries,
  type DefinitionRegistry,
  type JournalEntry,
  type Vault,
} from '@vanguard/game-engine';
import { AppError } from '../api/errors';
import { legOf } from '../armies/records';
import { getBalancesByAccount, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { loadPayingChoice } from '../assets/paying';
import { byAge, loadBuildings, statusAt, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';

/**
 * Where money is (spec 9.8). Every player has an account of their own, and one
 * in each of their banks. Movements go through the ledger, like all others; this
 * decides which account they go into and out of.
 */

export interface PlayerVault extends Vault {
  /** The bank it is in; null for the player's own account. */
  building: BuildingRecord | null;
  /** Whether orders can be paid from it: only the chosen one, or all of them. */
  pays: boolean;
}

/** Which of these buildings have an army next to them that is ordered to attack them. */
async function underAttack(
  registry: DefinitionRegistry,
  db: DbExecutor,
  banks: readonly BuildingRecord[],
  /** Game time, ms. */
  now: number,
): Promise<Set<string>> {
  if (banks.length === 0) return new Set();
  const attackers = await db
    .select()
    .from(armies)
    .where(
      and(
        eq(armies.status, 'active'),
        eq(armies.targetOrder, 'attack'),
        inArray(
          armies.targetBuildingId,
          banks.map((b) => b.id),
        ),
      ),
    );
  const { engagementRadius } = registry.config.battle;
  return new Set(
    banks
      .filter((b) =>
        attackers.some(
          (a) =>
            a.targetBuildingId === b.id &&
            distanceBetween(positionAt(legOf(a), now), tileCentre({ x: b.tileX, y: b.tileY })) <=
              engagementRadius,
        ),
      )
      .map((b) => b.id),
  );
}

/**
 * The accounts of a player that can be used, in the order in which they are paid
 * into: the one they have chosen first, then their own, then those in finished
 * banks, the oldest first. With automatic payment none is chosen, so that coins
 * go first where nobody can raid them.
 */
export async function loadVaults(
  registry: DefinitionRegistry,
  db: DbExecutor,
  worldId: string,
  playerId: string,
  /** Game time, ms. */
  now: number,
): Promise<PlayerVault[]> {
  const { anyAccount } = await loadPayingChoice(db, worldId, playerId);
  const rows = await db
    .select()
    .from(bankAccounts)
    .where(
      and(
        eq(bankAccounts.worldId, worldId),
        eq(bankAccounts.playerId, playerId),
        isNull(bankAccounts.closedAt),
      ),
    );
  const bankIds = rows.flatMap((r) => r.bankBuildingId ?? []);
  const banks = new Map(
    (bankIds.length === 0 ? [] : await loadBuildings(db, inArray(buildings.id, bankIds)))
      .filter((b) => statusAt(b, now) === 'active')
      .map((b) => [b.id, b]),
  );
  const attacked = await underAttack(registry, db, [...banks.values()], now);
  const { currency, defaultLimit } = registry.config.money;
  const balances = await getBalancesByAccount(
    db,
    rows.map((r) => r.accountId),
  );
  const vaults = rows.flatMap((row): (Omit<PlayerVault, 'pays'> & { row: BankAccountRow })[] => {
    const building = row.bankBuildingId ? banks.get(row.bankBuildingId) : null;
    if (building === undefined) return [];
    const limit = building
      ? registry.buildings.get(building.buildingType)?.bank?.limit
      : defaultLimit;
    if (limit === undefined) return [];
    return [
      {
        row,
        accountId: row.accountId,
        building,
        balance: balances.get(row.accountId)?.[currency] ?? 0,
        limit,
        frozen: building !== null && (building.damagedAt !== null || attacked.has(building.id)),
      },
    ];
  });
  const chosen = (v: { row: BankAccountRow }) => v.row.chosenAt?.getTime() ?? 0;
  const usual = (a: Pick<PlayerVault, 'building'>, b: Pick<PlayerVault, 'building'>) =>
    a.building && b.building
      ? byAge(a.building, b.building)
      : Number(a.building !== null) - Number(b.building !== null);
  vaults.sort(usual);
  const first = anyAccount
    ? vaults[0]
    : vaults.reduce((a, b) => (chosen(b) > chosen(a) ? b : a), vaults[0]!);
  return [first, ...vaults.filter((v) => v !== first)]
    .filter((v) => v !== undefined)
    .map(({ row: _row, ...vault }, i) => ({ ...vault, pays: anyAccount || i === 0 }));
}

/**
 * The accounts that orders are paid from, in the order in which they are used
 * up. Refuses to pay from a chosen one that is frozen.
 */
export function payingVaults(vaults: readonly PlayerVault[]): PlayerVault[] {
  const payers = fullestVaults(vaults.filter((v) => v.pays));
  if (payers.length === 0) throw accountFrozen();
  return payers;
}

/** Ledger entries that pay for an order. Brings the balances up to date, like `deposit`. */
export function payOut(
  registry: DefinitionRegistry,
  vaults: readonly PlayerVault[],
  amount: number,
  toAccountId: string,
): JournalEntry[] {
  const payers = payingVaults(vaults);
  const taken = collectMoney(amount, payers);
  if ([...taken.values()].reduce((sum, n) => sum + n, 0) < amount) throw notEnoughCoins();
  return payers.flatMap((vault) => {
    const n = taken.get(vault.accountId) ?? 0;
    if (n === 0) return [];
    vault.balance -= n;
    return transferEntries(vault.accountId, toAccountId, {
      [registry.config.money.currency]: n,
    });
  });
}

export const notEnoughCoins = () =>
  new AppError(409, 'INSUFFICIENT_ASSETS', 'Not enough coins where you pay from.');

export const accountFrozen = () =>
  new AppError(
    409,
    'ACCOUNT_FROZEN',
    'This account is frozen, because its bank is damaged or under attack. Choose another one.',
  );

/**
 * What happens to money that fits into none of the accounts: the whole thing is
 * refused (sales), it is lost (income), or it goes into the player's own account
 * all the same, above its limit (refunds).
 */
export type WhenFull = 'refuse' | 'lose' | 'exceed';

/**
 * Ledger entries that pay a player, into the first accounts with room. The
 * balances of the `vaults` are brought up to date, so that several payments can
 * be part of one posting.
 */
export function deposit(
  registry: DefinitionRegistry,
  vaults: readonly PlayerVault[],
  amount: number,
  fromAccountId: string,
  whenFull: WhenFull,
): JournalEntry[] {
  const { placed, left } = spreadMoney(amount, vaults);
  if (left > 0 && whenFull === 'refuse') {
    throw new AppError(409, 'ACCOUNTS_FULL', 'There is no room for the money in any account.');
  }
  if (left > 0 && whenFull === 'exceed') {
    const own = vaults.find((v) => !v.building);
    if (!own) throw new Error('A player without an account for money');
    placed.set(own.accountId, (placed.get(own.accountId) ?? 0) + left);
  }
  const { currency } = registry.config.money;
  return [...placed].flatMap(([accountId, n]) => {
    const vault = vaults.find((v) => v.accountId === accountId)!;
    vault.balance += n;
    return transferEntries(fromAccountId, accountId, { [currency]: n });
  });
}

/** Puts one account first, if the player still has it. */
export const preferring = (
  vaults: readonly PlayerVault[],
  accountId: string | null,
): PlayerVault[] => [
  ...vaults.filter((v) => v.accountId === accountId),
  ...vaults.filter((v) => v.accountId !== accountId),
];

/** The open accounts in a bank, and what is in them, whoever they belong to. */
async function accountsIn(registry: DefinitionRegistry, db: DbExecutor, buildingId: string) {
  const rows = await db
    .select()
    .from(bankAccounts)
    .where(and(eq(bankAccounts.bankBuildingId, buildingId), isNull(bankAccounts.closedAt)))
    .orderBy(asc(bankAccounts.createdAt), asc(bankAccounts.accountId));
  const balances = await getBalancesByAccount(
    db,
    rows.map((r) => r.accountId),
  );
  const { currency } = registry.config.money;
  return rows.map((r) => ({ ...r, balance: balances.get(r.accountId)?.[currency] ?? 0 }));
}

export const holdsMoney = async (
  registry: DefinitionRegistry,
  db: DbExecutor,
  buildingId: string,
): Promise<boolean> =>
  (await accountsIn(registry, db, buildingId)).some((account) => account.balance > 0);

/**
 * Attackers carry off money in proportion to the damage they have just done
 * (spec 16.7). It is theirs at once. What their accounts have no room for stays
 * in the bank. Returns how much they got.
 */
export async function raidBank(
  ctx: GameContext,
  tx: Transaction,
  bank: BuildingRecord,
  by: {
    playerId: string;
    /** What is left of the building after the hit. */
    health: number;
    /** Game time, ms. */
    at: number;
  },
): Promise<number> {
  const { definitions } = ctx;
  const full = definitions.buildings.get(bank.buildingType);
  if (!full?.bank) return 0;
  const { worldId } = bank;
  const robbed = await accountsIn(definitions, tx, bank.id);
  const vaults = await loadVaults(definitions, tx, worldId, by.playerId, by.at);
  const hit = { before: bank.health, after: by.health, full: full.health };
  const entries: JournalEntry[] = [];
  let taken = 0;
  for (const { accountId, balance } of robbed) {
    const loose = raidedMoney(balance, hit, definitions.config.money.raidPercent);
    const room = loose - spreadMoney(loose, vaults).left;
    if (room <= 0) continue;
    entries.push(...deposit(definitions, vaults, room, accountId, 'refuse'));
    taken += room;
  }
  if (taken === 0) return 0;
  await postTransaction(tx, {
    worldId,
    type: 'BANK_RAID',
    actorPlayerId: by.playerId,
    reference: { type: 'building', id: bank.id },
    description: `Carried off ${taken} coins from the bank at (${bank.tileX}, ${bank.tileY})`,
    gameTime: by.at,
    entries,
  });
  return taken;
}

/**
 * Closes the accounts in a bank that is gone or has another owner. What is left
 * in them is lost with a destroyed bank, and otherwise goes to the player's own
 * account.
 */
export async function closeBankAccounts(
  ctx: GameContext,
  tx: Transaction,
  bank: BuildingRecord,
  how: 'destroyed' | 'sold',
  /** Game time, ms. */
  at: number,
): Promise<void> {
  const { definitions } = ctx;
  const { worldId } = bank;
  const { currency } = definitions.config.money;
  const open = await accountsIn(definitions, tx, bank.id);
  if (open.length === 0) return;
  await tx
    .update(bankAccounts)
    .set({ closedAt: ctx.wallClock.now() })
    .where(and(eq(bankAccounts.bankBuildingId, bank.id), isNull(bankAccounts.closedAt)));
  for (const { accountId, playerId, balance } of open) {
    if (balance > 0) {
      const place = `the bank at (${bank.tileX}, ${bank.tileY})`;
      await postTransaction(tx, {
        worldId,
        type: how === 'destroyed' ? 'BANK_DESTROYED' : 'BANK_TRANSFER',
        actorPlayerId: null,
        reference: { type: 'building', id: bank.id },
        description:
          how === 'destroyed' ? `Lost in the ruins of ${place}` : `Taken out of ${place}`,
        gameTime: at,
        entries:
          how === 'destroyed'
            ? transferEntries(accountId, await getSystemAccountId(tx, worldId, 'battle'), {
                [currency]: balance,
              })
            : deposit(
                definitions,
                await loadVaults(definitions, tx, worldId, playerId, at),
                balance,
                accountId,
                'exceed',
              ),
      });
    }
    await publishToPlayer(tx, playerId, 'player.bank.changed', {});
  }
}

/** How much a player has carried off from a bank so far, over all the hits. */
export async function raidedBy(
  tx: Transaction,
  bankBuildingId: string,
  playerId: string,
): Promise<number> {
  const [row] = await tx
    .select({ total: sum(assetJournalEntries.quantityDelta) })
    .from(assetTransactions)
    .innerJoin(assetJournalEntries, eq(assetJournalEntries.transactionId, assetTransactions.id))
    .where(
      and(
        eq(assetTransactions.transactionType, 'BANK_RAID'),
        eq(assetTransactions.referenceType, 'building'),
        eq(assetTransactions.referenceId, bankBuildingId),
        eq(assetTransactions.actorPlayerId, playerId),
        gt(assetJournalEntries.quantityDelta, 0),
      ),
    );
  return Number(row?.total ?? 0);
}
