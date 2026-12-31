import { assetName } from '../game/definitions';
import type { Typed } from '../game/trades';
import { AssetIcon } from './Assets';

/** A number for each of a list of assets; empty means none. */
export function AmountInputs({
  ids,
  held,
  values,
  onChange,
}: {
  ids: readonly string[];
  /** How many there are, where that is known. */
  held?: Readonly<Record<string, number>>;
  values: Typed;
  onChange: (values: Typed) => void;
}) {
  return (
    <div className="amount-inputs">
      {ids.map((id) => (
        <label key={id} className="amount-input">
          <AssetIcon id={id} />
          <span className="deposit-name">{assetName(id)}</span>
          {held && <span className="muted">of {(held[id] ?? 0).toLocaleString()}</span>}
          <input
            type="number"
            min={0}
            max={held?.[id]}
            placeholder="0"
            value={values[id] ?? ''}
            onChange={(e) => onChange({ ...values, [id]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
