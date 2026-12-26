import type { AssetBalances } from '@vanguard/shared';
import { assetName, RESOURCE_IDS } from '../game/definitions';

export function ResourceDot({ id }: { id: string }) {
  return <span className={`resource-dot resource-${id}`} />;
}

/** The player's resources in the top bar. */
export function ResourceBar({ balances }: { balances: AssetBalances }) {
  return (
    <ul className="resource-bar" aria-label="Your resources">
      {RESOURCE_IDS.map((id) => (
        <li key={id} title={assetName(id)}>
          <ResourceDot id={id} />
          <span className="visually-hidden">{assetName(id)}</span>
          {(balances[id] ?? 0).toLocaleString()}
        </li>
      ))}
    </ul>
  );
}

/** A cost list. With `balances`, amounts the player cannot afford are highlighted. */
export function AmountList({
  amounts,
  balances,
}: {
  amounts: Readonly<Record<string, number>>;
  balances?: AssetBalances;
}) {
  return (
    <span className="amount-list">
      {Object.entries(amounts).map(([id, n]) => (
        <span
          key={id}
          className={balances && (balances[id] ?? 0) < n ? 'amount short' : 'amount'}
          title={assetName(id)}
        >
          <ResourceDot id={id} />
          <span className="visually-hidden">{assetName(id)}</span>
          {n.toLocaleString()}
        </span>
      ))}
    </span>
  );
}
