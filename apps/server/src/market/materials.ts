import type { Transaction } from '@vanguard/db';
import { commoditiesOf, needName, transferEntries, type JournalEntry } from '@vanguard/game-engine';
import type { BuyMaterials, MaterialsOffer, Needs } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { findPlayerAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { loadVaults, payOut, payingVaults } from '../bank/accounts';
import { playersWithWorking } from '../buildings/abilities';
import type { GameContext } from '../context';
import { missingGoods } from '../logistics/sources';
import { quoteTrade, settlePrice, taxEntries, taxNote } from './service';

/**
 * Buys from the market what is missing for a construction or research order
 * (spec 8.8), if the player has agreed to it. Without their agreement it refuses
 * the order with `CAN_BUY_MATERIALS` and what it would take, and if the market
 * cannot help, with the reason.
 *
 * Returns what was bought. It lies in the main inventory, for `payForOrder` to
 * take in the same turn, whether or not there is room for it there.
 */
export async function buyMissing(
  ctx: GameContext,
  tx: Transaction,
  who: { worldId: string; playerId: string; now: number },
  order: {
    cost: Readonly<Needs>;
    buy: BuyMaterials | undefined;
    /** What they are for, for the history. */
    purpose: string;
    reference: { type: string; id: string };
  },
): Promise<Record<string, number>> {
  const { worldId, playerId, now } = who;
  const registry = ctx.definitions;
  const { currency } = registry.config.money;
  const missing = await missingGoods(registry, tx, who, order.cost);
  const wanted = Object.entries(missing);
  if (wanted.length === 0) return {};
  const commodities = new Map(commoditiesOf(registry).map((c) => [c.id, c]));
  // Something that the market does not trade in: the refusal for it says enough.
  if (wanted.some(([id]) => !commodities.has(id))) return {};

  const named = (id: string) => needName(registry, id).toLowerCase();
  const refuse = (why: string) =>
    new AppError(409, 'INSUFFICIENT_ASSETS', `Not enough ${named(wanted[0]![0])}. ${why}`);
  const banks = await playersWithWorking(ctx, tx, worldId, [playerId], (d) => !!d.market);
  if (!banks.has(playerId)) throw refuse('A working bank would let you buy it from the market.');

  const trades = [];
  for (const [id, quantity] of wanted) {
    const trade = await quoteTrade(ctx, tx, worldId, commodities.get(id)!, {
      side: 'buy',
      quantity,
    });
    const { quote } = trade;
    if (!quote.ok) {
      throw refuse(`The market has only ${trade.stock.toLocaleString('en')} × ${named(id)}.`);
    }
    trades.push({ trade, total: quote.total, tax: quote.tax });
  }
  const offer: MaterialsOffer = {
    goods: missing,
    coins: trades.reduce((sum, t) => sum + t.total, 0),
    tax: trades.reduce((sum, t) => sum + t.tax, 0),
  };

  const vaults = await loadVaults(registry, tx, worldId, playerId, now);
  const inHand = payingVaults(vaults).reduce((sum, v) => sum + v.balance, 0);
  const needed = offer.coins + (order.cost[currency] ?? 0);
  if (needed > inHand) {
    throw refuse(`Buying it would take ${needed.toLocaleString('en')} coins in all.`);
  }
  if (!order.buy || offer.coins > order.buy.maxCoins) {
    throw new AppError(
      409,
      'CAN_BUY_MATERIALS',
      order.buy
        ? `The price has changed: it is ${offer.coins.toLocaleString('en')} coins now.`
        : 'What is missing can be bought from the market.',
      undefined,
      offer,
    );
  }

  const accountId = await findPlayerAccountId(tx, worldId, playerId);
  if (!accountId) throw new Error(`Player ${playerId} has no account`);
  const mintAccountId = trades[0]!.trade.mintAccountId;
  const goodsEntries: JournalEntry[] = trades.flatMap(({ trade }) =>
    transferEntries(trade.stockAccountId, accountId, { [trade.commodity.id]: trade.quantity }),
  );
  const bought = wanted.map(([id, n]) => `${n} × ${needName(registry, id)}`).join(', ');
  await postTransaction(tx, {
    worldId,
    type: 'MARKET_PURCHASE',
    actorPlayerId: playerId,
    reference: order.reference,
    description: `Bought ${bought} for ${offer.coins} coins${taxNote(offer.tax)}, for ${order.purpose}`,
    gameTime: now,
    entries: [
      ...payOut(registry, vaults, offer.coins, mintAccountId),
      ...goodsEntries,
      ...(await taxEntries(ctx, tx, worldId, mintAccountId, offer.tax)),
    ],
  });
  for (const { trade } of trades) await settlePrice(ctx, tx, trade);
  return missing;
}
