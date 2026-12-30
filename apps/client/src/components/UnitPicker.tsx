import { useState } from 'react';
import type { ReactNode } from 'react';
import type { AssetAmounts, AssetBalances } from '@vanguard/shared';
import { assetName, definitions } from '../game/definitions';
import { useCommand } from '../state/useCommand';
import { AssetIcon } from './Assets';

/**
 * Chooses how many of each unit to move. Give it a `key` that changes with
 * `available`, so that the numbers start afresh after a move.
 */
export function UnitPicker({
  available,
  startWith,
  submitLabel,
  keepOne = false,
  describe,
  onSubmit,
}: {
  available: AssetBalances;
  startWith: 'all' | 'none';
  submitLabel: string;
  /** At least one unit must stay behind. */
  keepOne?: boolean;
  /** A remark about the current choice. */
  describe?: (chosen: AssetAmounts) => ReactNode;
  onSubmit: (units: AssetAmounts) => Promise<unknown>;
}) {
  const ids = [...definitions.units.keys()].filter((id) => (available[id] ?? 0) > 0);
  const { busy, error, run } = useCommand();
  const [texts, setTexts] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(ids.map((id) => [id, String(startWith === 'all' ? available[id] : 0)])),
  );
  const amounts = ids.map((id) => {
    const text = texts[id] ?? '';
    const n = /^\d+$/.test(text) ? Number(text) : NaN;
    return { id, text, n, held: available[id] ?? 0 };
  });
  const valid = amounts.every((a) => a.n <= a.held); // NaN fails too.
  const chosen = Object.fromEntries(amounts.filter((a) => a.n > 0).map((a) => [a.id, a.n]));
  const none = Object.keys(chosen).length === 0;
  const everything = amounts.every((a) => a.n === a.held);
  const set = (id: string, text: string) => setTexts((all) => ({ ...all, [id]: text }));

  return (
    <form
      className="unit-picker"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => onSubmit(chosen));
      }}
    >
      {amounts.map(({ id, text, held }) => (
        <div key={id} className="inline-form">
          <AssetIcon id={id} />
          <span className="deposit-name">{assetName(id)}</span>
          <input
            type="number"
            min={0}
            max={held}
            value={text}
            aria-label={`Number of ${assetName(id)}`}
            onChange={(e) => set(id, e.target.value)}
          />
          <button type="button" className="small" onClick={() => set(id, String(held))}>
            All {held.toLocaleString()}
          </button>
        </div>
      ))}
      {valid && !none && describe?.(chosen)}
      {valid && keepOne && everything && (
        <p className="muted">Leave at least one unit behind to split the army.</p>
      )}
      <button type="submit" disabled={busy || !valid || none || (keepOne && everything)}>
        {submitLabel}
      </button>
      {error && <p className="form-error">{error}</p>}
    </form>
  );
}
