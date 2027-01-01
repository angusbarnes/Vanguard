import { accountName, COINS, payingAccount } from '../game/bank';
import { useAct, usePlay } from '../state/play';

/**
 * Chooses the account that everything is paid from. The server remembers it, so
 * the choice holds everywhere. Says nothing to a player with one account, nor
 * beside a cost without coins.
 */
export function AccountSelect({
  income = false,
  label = income ? 'Coins into' : 'Pay from',
  cost,
}: {
  /** Coins are paid into it here, and go to another account when they cannot. */
  income?: boolean;
  label?: string;
  cost?: Readonly<Record<string, number>>;
}) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  const accounts = game.bank?.accounts ?? [];
  const paying = payingAccount(game.bank);
  if ((cost && !cost[COINS]) || !paying || (accounts.length < 2 && !paying.frozen)) return null;
  return (
    <label className="field">
      {label}
      <select
        value={paying.id}
        disabled={busy}
        onChange={(e) => act(() => game.chooseAccount(e.target.value))}
      >
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {accountName(a)}: {a.balance.toLocaleString()}
            {a.frozen && ', frozen'}
          </option>
        ))}
      </select>
      {paying.frozen && (
        <span className="warn">
          {income
            ? 'Frozen: coins go into another account.'
            : 'This bank is damaged or under attack: nothing can be paid.'}
        </span>
      )}
    </label>
  );
}
