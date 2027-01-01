import type { BankAccount, BankResponse } from '@vanguard/shared';
import { definitions } from './definitions';
import { placeName } from './stores';

/** Money and accounts (spec 9.8). */

export const COINS = definitions.config.money.currency;

/** The bank it is in, or what the account that everyone has is called. */
export const accountName = ({ building }: BankAccount): string =>
  building ? placeName({ ...building, buildingType: 'bank' }) : 'Own account';

export const payingAccount = (bank: BankResponse | null): BankAccount | undefined =>
  bank?.accounts.find((a) => a.paying);

/** What can be spent now: everything is paid from one account, which may be frozen. */
export function spendable(bank: BankResponse | null): number {
  const account = payingAccount(bank);
  return account && !account.frozen ? account.balance : 0;
}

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
