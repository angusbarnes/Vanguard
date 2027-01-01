import { eq } from 'drizzle-orm';
import { bankAccounts, type Transaction, type WorldRow } from '@vanguard/db';
import {
  collectMoney,
  DAY_MS,
  nextOccurrence,
  tariffOn,
  transferEntries,
} from '@vanguard/game-engine';
import { AUTOMATIC, type BankResponse, type BankTransferRequest } from '@vanguard/shared';
import { memoryOf, remember } from '../world/memory';
import { AppError } from '../api/errors';
import { ensurePlayerAccount, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { loadPayingChoice, savePayingChoice } from '../assets/paying';
import { runInWorld } from '../world/commands';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { readWorld } from '../world/queue';
import { publishToPlayer } from '../realtime/publish';
import type { DueEvent } from '../scheduler/handlers';
import { getWorldSettings } from '../world/settings';
import { accountFrozen, loadVaults } from './accounts';

/** What players do with their money, and what the server does with it (spec 9.8). */

export async function getBank(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<BankResponse> {
  await ensurePlayerAccount(ctx, world, playerId);
  const vaults = await readWorld(ctx, async () => {
    const now = await getGameTime(ctx, ctx.db, world.id);
    return loadVaults(ctx.definitions, ctx.db, world.id, playerId, now);
  });
  const { serverTariffPercent } = await getWorldSettings(ctx.db, ctx.definitions, world.id);
  const { anyAccount } = await loadPayingChoice(ctx.db, world.id, playerId);
  return {
    accounts: vaults.map(({ accountId, building, balance, limit, frozen, pays }) => ({
      id: accountId,
      building: building && {
        id: building.id,
        name: building.name,
        x: building.tileX,
        y: building.tileY,
      },
      balance,
      limit,
      frozen,
      paying: pays,
    })),
    automatic: anyAccount,
    tariff: {
      percent: serverTariffPercent,
      nextAt: new Date(nextOccurrence(ctx.wallClock.now().getTime(), DAY_MS)).toISOString(),
    },
  };
}

const notFound = () => new AppError(404, 'ACCOUNT_NOT_FOUND', 'You have no such account.');

/**
 * From now on, orders are paid from this account, and sales into it. Or, with
 * `AUTOMATIC`, orders are paid from the fullest account and then from the next.
 */
export async function choosePayingAccount(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  accountId: string,
): Promise<BankResponse> {
  await runInWorld(ctx, world.id, async (tx, now) => {
    const anyAccount = accountId === AUTOMATIC;
    if (!anyAccount) {
      const vaults = await loadVaults(ctx.definitions, tx, world.id, playerId, now);
      if (!vaults.some((v) => v.accountId === accountId)) throw notFound();
      // Always later than the choice before, however fast the two were.
      const last = memoryOf(tx)
        .bankAccounts.by('player', playerId)
        .filter((a) => a.worldId === world.id)
        .reduce((latest, a) => Math.max(latest, a.chosenAt?.getTime() ?? 0), 0);
      const chosenAt = Math.max(ctx.wallClock.now().getTime(), last + 1);
      await remember(
        tx,
        bankAccounts,
        tx
          .update(bankAccounts)
          .set({ chosenAt: new Date(chosenAt) })
          .where(eq(bankAccounts.accountId, accountId))
          .returning(),
      );
    }
    await savePayingChoice(tx, world.id, playerId, { anyAccount });
    await publishToPlayer(tx, playerId, 'player.bank.changed', {});
  });
  return getBank(ctx, world, playerId);
}

/** Moves money between two accounts of the same player, at once and from anywhere. */
export async function transferMoney(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  { fromId, toId, amount }: BankTransferRequest,
): Promise<BankResponse> {
  if (fromId === toId) {
    throw new AppError(400, 'SAME_ACCOUNT', 'Choose two different accounts.');
  }
  await runInWorld(ctx, world.id, async (tx, now) => {
    const vaults = await loadVaults(ctx.definitions, tx, world.id, playerId, now);
    const from = vaults.find((v) => v.accountId === fromId);
    const to = vaults.find((v) => v.accountId === toId);
    if (!from || !to) throw notFound();
    if (from.frozen || to.frozen) throw accountFrozen();
    if (amount > from.balance) {
      throw new AppError(409, 'INSUFFICIENT_ASSETS', 'There is not that much in the account.');
    }
    if (amount > to.limit - to.balance) {
      throw new AppError(409, 'ACCOUNT_FULL', 'The other account has no room for that much.');
    }
    await postTransaction(tx, {
      worldId: world.id,
      type: 'BANK_TRANSFER',
      actorPlayerId: playerId,
      description: `Moved ${amount} coins between accounts`,
      gameTime: now,
      entries: transferEntries(fromId, toId, { [ctx.definitions.config.money.currency]: amount }),
    });
  });
  return getBank(ctx, world, playerId);
}

/**
 * Handler for SERVER_TARIFF, once per real day. Every player pays the same part
 * of all they have, from the fullest account first; being frozen does not
 * protect one. The coins leave the game, which is what the tariff is for. After
 * a downtime each missed day is charged once, at the rate that applied then.
 */
export async function chargeServerTariff(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const { worldId, dueGameTime: now, dueRealTime } = event;
  if (dueRealTime === null) return;
  const { definitions } = ctx;
  const { serverTariffPercent } = await getWorldSettings(
    tx,
    definitions,
    worldId,
    new Date(dueRealTime),
  );
  if (serverTariffPercent === 0) return;
  const mint = await getSystemAccountId(tx, worldId, 'mint');
  const joined = memoryOf(tx)
    .accounts.all()
    .filter((a) => a.worldId === worldId && a.accountType === 'PLAYER')
    .map((a) => ({ playerId: a.ownerPlayerId }))
    .sort((a, b) => (a.playerId! < b.playerId! ? -1 : 1));
  for (const { playerId } of joined) {
    if (!playerId) continue;
    const vaults = await loadVaults(definitions, tx, worldId, playerId, now);
    const due = tariffOn(vaults, serverTariffPercent);
    if (due === 0) continue;
    await postTransaction(tx, {
      worldId,
      type: 'SERVER_TARIFF',
      actorPlayerId: null,
      reference: { type: 'player', id: playerId },
      description: `Server tariff: ${serverTariffPercent}% of all coins`,
      gameTime: now,
      entries: [...collectMoney(due, vaults)].flatMap(([accountId, n]) =>
        transferEntries(accountId, mint, { [definitions.config.money.currency]: n }),
      ),
    });
    await publishToPlayer(tx, playerId, 'player.notification', {
      message: `The server has taken its tariff of ${serverTariffPercent}%: ${due.toLocaleString('en')} coins.`,
    });
  }
}
