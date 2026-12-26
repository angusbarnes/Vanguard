import { useEffect, useState } from 'react';
import type { AssetBalances, LedgerTransaction } from '@vanguard/shared';
import { fetchTransactions } from '../api/game';
import { assetName, RESOURCE_IDS } from '../game/definitions';
import { formatGameTime } from '../game/format';
import { useCommand } from '../state/useCommand';
import { ResourceDot } from './Assets';
import { Panel } from './Panel';

/** Balances and the ledger history behind them. */
export function EconomyPanel({
  balances,
  onClose,
}: {
  balances: AssetBalances;
  onClose: () => void;
}) {
  const [transactions, setTransactions] = useState<readonly LedgerTransaction[] | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const { busy, error, run } = useCommand();

  // Balances change exactly when the ledger does, so reload from the top.
  useEffect(() => {
    let cancelled = false;
    void run(async () => {
      const page = await fetchTransactions();
      if (cancelled) return;
      setTransactions(page.transactions);
      setCursor(page.nextCursor);
    });
    return () => {
      cancelled = true;
    };
  }, [balances, run]);

  const loadMore = () =>
    run(async () => {
      if (cursor === null) return;
      const page = await fetchTransactions(cursor);
      setTransactions((all) => [...(all ?? []), ...page.transactions]);
      setCursor(page.nextCursor);
    });

  return (
    <Panel title="Economy" onClose={onClose}>
      <h3>Resources</h3>
      <ul className="deposit-list">
        {RESOURCE_IDS.map((id) => (
          <li key={id}>
            <ResourceDot id={id} />
            <span className="deposit-name">{assetName(id)}</span>
            <span className="number">{(balances[id] ?? 0).toLocaleString()}</span>
          </li>
        ))}
      </ul>
      <h3>Transactions</h3>
      {error && <p className="form-error">{error}</p>}
      <ul className="transaction-list">
        {transactions?.map((t) => (
          <li key={t.id}>
            <div>{t.description}</div>
            <div className="transaction-changes">
              {Object.entries(t.changes).map(([id, n]) => (
                <span key={id} className={n > 0 ? 'gain' : 'loss'}>
                  {n > 0 ? '+' : '−'}
                  {Math.abs(n).toLocaleString()} {assetName(id).toLowerCase()}
                </span>
              ))}
            </div>
            <time className="muted">{formatGameTime(t.gameTime)}</time>
          </li>
        ))}
      </ul>
      {cursor !== null && (
        <button type="button" disabled={busy} onClick={loadMore}>
          Load older
        </button>
      )}
    </Panel>
  );
}
