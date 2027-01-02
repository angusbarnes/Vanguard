import { describeRoom, type Store } from '../game/stores';

/** Chooses between the main inventory and the warehouses. Says nothing without any. */
export function StoreSelect({
  label,
  stores,
  value,
  amountOf,
  first,
  onChange,
}: {
  label: string;
  stores: readonly Store[];
  value: string;
  /** Goods to tell the amount of, for each store. */
  amountOf?: string;
  /** A choice ahead of the stores, such as leaving it to the game. */
  first?: { id: string; label: string };
  onChange: (id: string) => void;
}) {
  if (stores.length + (first ? 1 : 0) < 2) return null;
  const facts = (s: Store) =>
    [
      amountOf && `has ${(s.goods[amountOf] ?? 0).toLocaleString()}`,
      (amountOf || s.room.of === 'everything') &&
        describeRoom(s, amountOf).replace(/^./, (c) => c.toLowerCase()),
    ]
      .filter(Boolean)
      .join(', ');
  return (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {first && <option value={first.id}>{first.label}</option>}
        {stores.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
            {facts(s) && `: ${facts(s)}`}
          </option>
        ))}
      </select>
    </label>
  );
}
