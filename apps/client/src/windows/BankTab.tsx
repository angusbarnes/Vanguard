import { useState } from 'react';
import type { BankAccount } from '@vanguard/shared';
import { AssetIcon } from '../components/Assets';
import { accountName, allCoins, COINS } from '../game/bank';
import { formatDuration } from '../game/format';
import { useAct, usePlay, useRealNow } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Failure, Group, Hint, Meter } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Quantity } from '../ui/Quantity';

/** The player's accounts: what is in them, which one pays, and moving coins between them. */
export function BankTab() {
  const { game } = usePlay();
  const { bank } = game;
  const now = useRealNow();
  if (!bank) return <p className="muted">Loading…</p>;
  const { accounts, tariff } = bank;
  return (
    <>
      <div className="between">
        <span className="with-icon">
          <AssetIcon id={COINS} />
          <strong className="number">{allCoins(bank).toLocaleString()}</strong> coins in all
        </span>
        <Hint label="About accounts">
          Your own account cannot be raided, but it holds little. Every bank you own has an account
          that holds far more. Whoever damages a bank takes coins out of it, and while it is damaged
          or under attack nothing goes in or out. Everything is paid from the account you choose
          here, and sales are paid into it.
        </Hint>
      </div>
      {tariff.percent > 0 && (
        <p className="notice">
          <span>
            The server takes {tariff.percent}% of all your coins every day, the fullest account
            first. Next in {formatDuration(Math.max(0, Date.parse(tariff.nextAt) - now))}.
          </span>
        </p>
      )}
      <ul className="cards">
        {accounts.map((a) => (
          <Account key={a.id} account={a} only={accounts.length === 1} />
        ))}
      </ul>
      {accounts.length > 1 ? (
        <Transfer accounts={accounts} />
      ) : (
        <p className="muted">Build a bank to have room for more.</p>
      )}
    </>
  );
}

function Account({ account: a, only }: { account: BankAccount; only: boolean }) {
  const { game } = usePlay();
  const { showTile } = useUi();
  const { busy, act } = useAct();
  const { building } = a;
  return (
    <li className="tile-card">
      <div className="between">
        {building ? (
          <button type="button" className="link" onClick={() => showTile(building)}>
            {accountName(a)}
          </button>
        ) : (
          <strong>{accountName(a)}</strong>
        )}
        {a.frozen && (
          <span className="tag danger" title="The bank is damaged or under attack">
            Frozen
          </span>
        )}
      </div>
      <Meter
        label={accountName(a)}
        value={a.balance / a.limit}
        tone={a.balance >= a.limit ? 'warn' : 'normal'}
      />
      <div className="between">
        <span className="number">
          {a.balance.toLocaleString()} <span className="muted">of {a.limit.toLocaleString()}</span>
        </span>
        {a.paying
          ? !only && (
              <span className="with-icon gain">
                <Icon name="check" size={16} />
                Pays
              </span>
            )
          : !only && (
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => act(() => game.chooseAccount(a.id))}
              >
                Pay from this
              </button>
            )}
      </div>
    </li>
  );
}

function Transfer({ accounts }: { accounts: readonly BankAccount[] }) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  // The order of the list follows the one that pays, so it cannot decide this.
  const fullest = accounts.reduce((a, b) => (b.balance > a.balance ? b : a));
  const [fromId, setFromId] = useState(fullest.id);
  const [toId, setToId] = useState('');
  const [wanted, setWanted] = useState(0);
  const from = accounts.find((a) => a.id === fromId) ?? fullest;
  const others = accounts.filter((a) => a !== from);
  const to = others.find((a) => a.id === toId) ?? others[0]!;
  const room = Math.max(0, to.limit - to.balance);
  const most = Math.min(from.balance, room);
  const amount = Math.min(wanted, most);
  const problem =
    from.frozen || to.frozen
      ? `${accountName(from.frozen ? from : to)} is frozen until the bank is safe and repaired.`
      : from.balance === 0
        ? 'There is nothing in this account.'
        : room === 0
          ? 'There is no room in the other account.'
          : null;
  const choose = (
    label: string,
    value: BankAccount,
    options: readonly BankAccount[],
    onChange: (id: string) => void,
  ) => (
    <label className="field">
      {label}
      <select value={value.id} onChange={(e) => onChange(e.target.value)}>
        {options.map((a) => (
          <option key={a.id} value={a.id}>
            {accountName(a)}: {a.balance.toLocaleString()}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Group title="Move coins" hint="At once, from anywhere to anywhere.">
      <form
        className="tile-card"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await game.transferMoney({ fromId: from.id, toId: to.id, amount });
            setWanted(0);
            game.notify(`Moved ${amount.toLocaleString()} coins to ${accountName(to)}.`);
          });
        }}
      >
        <div className="fields">
          {choose('From', from, accounts, setFromId)}
          {choose('To', to, others, setToId)}
        </div>
        <Quantity label="Coins to move" value={amount} max={most} onChange={setWanted} />
        {problem && <p className="warn">{problem}</p>}
        <Failure message={error} />
        <div className="row end">
          <button
            type="submit"
            className="btn primary"
            disabled={busy || amount < 1 || problem !== null}
          >
            Move
          </button>
        </div>
      </form>
    </Group>
  );
}
