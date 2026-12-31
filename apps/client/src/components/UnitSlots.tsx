import type { AssetAmounts } from '@vanguard/shared';
import { assetName, definitions } from '../game/definitions';
import { Slot } from '../ui/Slot';
import { UNIT_IDS } from './Assets';

/** What a unit is good at, for the tip on its picture. */
export function unitStats(id: string): string {
  const u = definitions.units.get(id);
  return u
    ? `${u.name}: attack ${u.attack.soft} against soldiers and ${u.attack.armoured} against armour, defence ${u.defence}, health ${u.health}, speed ${u.mobility}`
    : id;
}

/** Units by type, always in the same order. */
export function UnitSlots({
  units,
  wounded = [],
  empty = 'No units',
}: {
  units: AssetAmounts;
  /** Types with units that are hurt. */
  wounded?: readonly string[];
  empty?: string;
}) {
  const present = UNIT_IDS.filter((id) => (units[id] ?? 0) > 0);
  if (present.length === 0) return <p className="muted">{empty}</p>;
  return (
    <div className="slot-grid">
      {present.map((id) => (
        <Slot
          key={id}
          id={id}
          name={assetName(id)}
          count={units[id] ?? 0}
          hint={`${unitStats(id)}${wounded.includes(id) ? '. Some are wounded.' : ''}`}
          {...(wounded.includes(id) && { badge: <span className="badge-wounded">✚</span> })}
        />
      ))}
    </div>
  );
}
