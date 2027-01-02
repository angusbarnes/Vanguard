import { formatCompact } from '../game/format';
import { AUTOMATIC } from '@vanguard/shared';
import { accountName, COINS, payingAccount } from '../game/bank';
import { useAct, usePlay } from '../state/play';

/**
 * Chooses the account that everything is paid from, or leaves it to the game.
 * The server remembers it, so the choice holds everywhere. Says nothing to a
 * player with one account, nor beside a cost without coins.
 */
export function AccountSelect({
  income = false,
  label = income ? 'Coins into' : 'Pay from',
  cost,
  compact,
}: {
  /** Coins are paid into it here, and go to another account when they cannot. */
  income?: boolean;
  label?: string;
  cost?: Readonly<Record<string, number>>;
  /** Shortens large balances. */
  compact?: boolean;
}) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  const { bank } = game;
  if (!bank || bank.accounts.length < 2 || (cost && !cost[COINS])) return null;
  const { accounts } = bank;
  const paying = payingAccount(bank);
  const free = accounts.filter((a) => !a.frozen).reduce((sum, a) => sum + a.balance, 0);
  const amount = (n: number) => (compact ? formatCompact(n) : n.toLocaleString());
  return (
    <label className="field">
      {label}
      <select
        value={paying?.id ?? AUTOMATIC}
        disabled={busy}
        onChange={(e) => act(() => game.chooseAccount(e.target.value))}
      >
        <option value={AUTOMATIC}>
          {income ? 'Automatic: own account first' : `Automatic: ${amount(free)}`}
        </option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {accountName(a)}: {amount(a.balance)}
            {a.frozen && ', frozen'}
          </option>
        ))}
      </select>
      {paying?.frozen && (
        <span className="warn">
          {income
            ? 'Frozen: coins go into another account.'
            : 'This bank is damaged or under attack: nothing can be paid.'}
        </span>
      )}
    </label>
  );
}
