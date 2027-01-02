import { useEffect, useState } from 'react';
import type { GoodsTotalsResponse, LedgerTransaction } from '@vanguard/shared';
import { fetchGoodsTotals, fetchTransactions } from '../api/game';
import { AssetIcon } from '../components/Assets';
import { assetName } from '../game/definitions';
import { compactNumbers, formatCompact, formatRealTime } from '../game/format';
import { usePlay } from '../state/play';
import { useCommand } from '../state/useCommand';
import { Failure, Group, Segmented } from '../ui/controls';

/** What happened to the player's goods and money, one by one or added up. */
export function HistoryTab() {
  const [view, setView] = useState<'events' | 'days'>('events');
  return (
    <>
      <Segmented
        label="Show"
        options={[
          { id: 'events', label: 'Events' },
          { id: 'days', label: 'By day' },
        ]}
        value={view}
        onChange={setView}
      />
      {view === 'events' ? <Events /> : <Days />}
    </>
  );
}

/** What changed the main inventory and the accounts, apart from what goes on all the time. */
function Events() {
  const { game } = usePlay();
  const { balances, bank, timeline } = game;
  const [transactions, setTransactions] = useState<readonly LedgerTransaction[] | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const { busy, error, run } = useCommand();

  // Nothing can be new unless a balance has changed, so reload from the top then.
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
      {transactions?.length === 0 && <p className="muted">Nothing has happened yet.</p>}
      <ul className="history">
        {transactions?.map((t) => (
          <li key={t.id}>
            <span>{compactNumbers(t.description)}</span>
            <span className="history-changes">
              {Object.entries(t.changes).map(([id, n]) => (
                <Change key={id} id={id} n={n} />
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

/** What the types of transactions are called here. Several can have the same name. */
const REASONS: Readonly<Record<string, string>> = {
  COLLECTION: 'Produced',
  PRODUCTION: 'Produced',
  INCOME: 'Income',
  CONSUMPTION: 'Eaten and used up',
  JOB_STARTED: 'Used in factories and barracks',
  JOB_COMPLETED: 'Made in factories and barracks',
  CONSTRUCTION: 'Building',
  REPAIR: 'Repairs',
  REPAIR_CANCELLED: 'Repairs',
  CONSTRUCTION_CANCELLED: 'Construction',
  DISMANTLED: 'Taken down',
  RESEARCH_STARTED: 'Research',
  SUPPLY: 'Used by armies',
  BATTLE_LOSSES: 'Lost in battle',
  BUILDING_DESTROYED: 'Destroyed buildings',
  CONVOY_RAIDED: 'Raids on convoys',
  TOLL: 'Tolls',
  MARKET_SALE: 'Market',
  MARKET_PURCHASE: 'Market',
  TRADE_ACCEPT: 'Trades',
  TRADE_OFFER: 'Trades',
  TRADE_RETURN: 'Trades',
  BANK_TRANSFER: 'Transfers to and from players',
  BANK_RAID: 'Raids on banks',
  BANK_DESTROYED: 'Raids on banks',
  SERVER_TARIFF: 'Server Tax',
  TROPHY: 'Trophies',
  GRANT: 'Starting resources',
  ADMIN_ADJUSTMENT: 'Corrections',
};

/** Everything that was gained and lost on each day, wherever it was. */
function Days() {
  const [totals, setTotals] = useState<GoodsTotalsResponse | null>(null);
  const { error, run } = useCommand();
  useEffect(() => {
    let cancelled = false;
    void run(async () => {
      const response = await fetchGoodsTotals();
      if (!cancelled) setTotals(response);
    });
    return () => {
      cancelled = true;
    };
  }, [run]);

  return (
    <>
      <Failure message={error} />
      {totals?.days.length === 0 && <p className="muted">Nothing has happened yet.</p>}
      {totals?.days.map(({ date, flows }, i) => (
        <Group
          key={date}
          title={new Date(`${date}T00:00Z`).toLocaleDateString(undefined, {
            timeZone: 'UTC',
            day: 'numeric',
            month: 'long',
          })}
          hint={
            i === 0 &&
            'Everything in all your stores, buildings, armies and accounts. Moving things between your own places does not count. Days begin at midnight UTC.'
          }
        >
          <ul className="history by-reason">
            {[...Map.groupBy(flows, (f) => REASONS[f.type] ?? 'Other')].map(([reason, list]) => (
              <li key={reason}>
                <span>{reason}</span>
                <span className="history-changes">
                  {[...Map.groupBy(list, (f) => f.assetId)].flatMap(([id, parts]) => {
                    const gained = parts.reduce((sum, f) => sum + f.gained, 0);
                    const lost = parts.reduce((sum, f) => sum + f.lost, 0);
                    return [
                      gained > 0 && <Change key={`${id}+`} id={id} n={gained} />,
                      lost > 0 && <Change key={`${id}-`} id={id} n={-lost} />,
                    ];
                  })}
                </span>
              </li>
            ))}
          </ul>
        </Group>
      ))}
    </>
  );
}

function Change({ id, n }: { id: string; n: number }) {
  return (
    <span
      className={n > 0 ? 'with-icon gain' : 'with-icon loss'}
      title={`${Math.abs(n).toLocaleString()} ${assetName(id)}`}
    >
      <AssetIcon id={id} />
      {n > 0 ? '+' : '−'}
      {formatCompact(Math.abs(n))}
      <span className="visually-hidden"> {assetName(id)}</span>
    </span>
  );
}
