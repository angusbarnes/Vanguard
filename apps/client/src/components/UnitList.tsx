import type { AssetBalances } from '@vanguard/shared';
import { assetName, definitions } from '../game/definitions';
import { AssetIcon } from './Assets';

/** Units by type, always in the same order. */
export function UnitList({ units }: { units: AssetBalances }) {
  const present = [...definitions.units.keys()].filter((id) => (units[id] ?? 0) > 0);
  if (present.length === 0) return <p className="muted">No units stationed here.</p>;
  return (
    <ul className="deposit-list">
      {present.map((id) => (
        <li key={id}>
          <AssetIcon id={id} />
          <span className="deposit-name">{assetName(id)}</span>
          <span className="number">{(units[id] ?? 0).toLocaleString()}</span>
        </li>
      ))}
    </ul>
  );
}
