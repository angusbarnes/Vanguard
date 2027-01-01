import type { BankAccount, BankResponse } from '@vanguard/shared';
import { definitions } from './definitions';
import { placeName } from './stores';

/** Money and accounts (spec 9.8). */

export const COINS = definitions.config.money.currency;

/** The bank it is in, or what the account that everyone has is called. */
export const accountName = ({ building }: BankAccount): string =>
  building ? placeName({ ...building, buildingType: 'bank' }) : 'Own account';

/** The one account that pays; none if the game finds them by itself. */
export const payingAccount = (bank: BankResponse | null): BankAccount | undefined =>
  bank?.automatic ? undefined : bank?.accounts.find((a) => a.paying);

/** What can be spent now: what is in the accounts that pay, as far as they are not frozen. */
export const spendable = (bank: BankResponse | null): number =>
  (bank?.accounts ?? [])
    .filter((a) => a.paying && !a.frozen)
    .reduce((sum, a) => sum + a.balance, 0);

export const allCoins = (bank: BankResponse | null): number =>
  (bank?.accounts ?? []).reduce((sum, a) => sum + a.balance, 0);

/** Takes the coins out of what has to come from a store. */
export function splitCoins(goods: Readonly<Record<string, number>>): {
  coins: number;
  goods: Record<string, number>;
} {
  const { [COINS]: coins = 0, ...rest } = goods;
  return { coins, goods: rest };
}
