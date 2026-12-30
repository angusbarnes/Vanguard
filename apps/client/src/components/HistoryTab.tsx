import { useEffect, useState } from 'react';
import type { Timeline } from '@vanguard/game-engine';
import type { AssetBalances, LedgerTransaction } from '@vanguard/shared';
import { fetchTransactions } from '../api/game';
import { assetName } from '../game/definitions';
import { formatRealTime } from '../game/format';
import { useCommand } from '../state/useCommand';

/** The ledger history of the player's central inventory. */
export function HistoryTab({
  balances,
  timeline,
}: {
  balances: AssetBalances;
  timeline: Timeline | null;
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
    <>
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
            <time className="muted">{formatRealTime(timeline, t.gameTime)}</time>
          </li>
        ))}
      </ul>
      {cursor !== null && (
        <button type="button" disabled={busy} onClick={loadMore}>
          Load older
        </button>
      )}
    </>
  );
}
