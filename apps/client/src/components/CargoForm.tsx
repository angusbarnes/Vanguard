import { useState } from 'react';
import type { AssetAmounts, Cargo } from '@vanguard/shared';
import { assetName, ITEM_IDS, RESOURCE_IDS } from '../game/definitions';
import { amountsOf, type Typed } from '../game/trades';
import type { Trophy } from '../game/trophies';
import { useCommand } from '../state/useCommand';
import { AmountInputs } from './AmountInputs';

const GOODS = [...RESOURCE_IDS, ...ITEM_IDS];

export interface Destination {
  key: string;
  label: string;
  /** Null without a limit. */
  freeSpace: number | null;
  /** "Send a convoy", or "Move" for goods that are carried by hand. */
  verb: string;
  send: (cargo: Cargo) => Promise<unknown>;
}

/** Chooses goods and trophies out of one store, and where they go. */
export function CargoForm({
  goods,
  trophies,
  destinations,
}: {
  goods: AssetAmounts;
  trophies: readonly Trophy[];
  destinations: readonly Destination[];
}) {
  const [typed, setTyped] = useState<Typed>({});
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [key, setKey] = useState('');
  const { busy, error, run } = useCommand();
  const to = destinations.find((d) => d.key === key) ?? destinations[0];
  const ids = GOODS.filter((id) => (goods[id] ?? 0) > 0);
  if (!to) {
    return <p className="muted">You have no other store that goods could go to.</p>;
  }
  if (ids.length + trophies.length === 0) return <p className="muted">There is nothing here.</p>;

  const { amounts, valid } = amountsOf(typed);
  const trophyIds = trophies.map((t) => t.instanceId).filter((id) => chosen.has(id));
  const size = Object.values(amounts).reduce((sum, n) => sum + n, 0) + trophyIds.length;
  const held = Object.entries(amounts).every(([id, n]) => n <= (goods[id] ?? 0));
  const fits = to.freeSpace === null || size <= to.freeSpace;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await to.send({ goods: amounts, trophyIds });
          setTyped({});
          setChosen(new Set());
        });
      }}
    >
      <label>
        To
        <select value={to.key} onChange={(e) => setKey(e.target.value)}>
          {destinations.map((d) => (
            <option key={d.key} value={d.key}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      {ids.length > 0 && <AmountInputs ids={ids} held={goods} values={typed} onChange={setTyped} />}
      {trophies.map((t) => (
        <label key={t.instanceId} className="check-line">
          <input
            type="checkbox"
            checked={chosen.has(t.instanceId)}
            onChange={() =>
              setChosen((all) => {
                const next = new Set(all);
                if (!next.delete(t.instanceId)) next.add(t.instanceId);
                return next;
              })
            }
          />
          {assetName(t.assetId)}: {t.battleName}
        </label>
      ))}
      {!held && <p className="warn">There is not that much here.</p>}
      {!fits && <p className="warn">There is only room for {to.freeSpace?.toLocaleString()}.</p>}
      <button type="submit" disabled={busy || !valid || size === 0 || !held || !fits}>
        {to.verb}
      </button>
      {error && <p className="form-error">{error}</p>}
    </form>
  );
}
