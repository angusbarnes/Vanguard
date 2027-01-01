import { useEffect, useState } from 'react';
import type { LedgerTransaction } from '@vanguard/shared';
import { fetchTransactions } from '../api/game';
import { AssetIcon } from '../components/Assets';
import { assetName } from '../game/definitions';
import { formatRealTime } from '../game/format';
import { usePlay } from '../state/play';
import { useCommand } from '../state/useCommand';
import { Failure } from '../ui/controls';

/** The ledger history of the player's main inventory and accounts. */
export function HistoryTab() {
  const { game } = usePlay();
  const { balances, bank, timeline } = game;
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
  }, [balances, bank, run]);

  const loadMore = () =>
    run(async () => {
      if (cursor === null) return;
      const page = await fetchTransactions(cursor);
      setTransactions((all) => [...(all ?? []), ...page.transactions]);
      setCursor(page.nextCursor);
    });

  return (
    <>
      <Failure message={error} />
      <ul className="history">
        {transactions?.map((t) => (
          <li key={t.id}>
            <span>{t.description}</span>
            <span className="history-changes">
              {Object.entries(t.changes).map(([id, n]) => (
                <span
                  key={id}
                  className={n > 0 ? 'with-icon gain' : 'with-icon loss'}
                  title={assetName(id)}
                >
                  <AssetIcon id={id} />
                  {n > 0 ? '+' : '−'}
                  {Math.abs(n).toLocaleString()}
                  <span className="visually-hidden"> {assetName(id)}</span>
                </span>
              ))}
            </span>
            <time className="muted">{formatRealTime(timeline, t.gameTime)}</time>
          </li>
        ))}
      </ul>
      {cursor !== null && (
        <button type="button" className="btn" disabled={busy} onClick={loadMore}>
          Load older
        </button>
      )}
    </>
  );
}
