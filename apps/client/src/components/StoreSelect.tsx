import type { Store } from '../game/stores';

/** Chooses between the main inventory and the warehouses. Says nothing without any. */
export function StoreSelect({
  label,
  stores,
  value,
  onChange,
}: {
  label: string;
  stores: readonly Store[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (stores.length < 2) return null;
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {stores.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
            {s.freeSpace !== null && `: room for ${s.freeSpace.toLocaleString()}`}
          </option>
        ))}
      </select>
    </label>
  );
}
