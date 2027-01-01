import { useState } from 'react';
import type { OwnedBuilding } from '@vanguard/shared';
import { AssetIcon, GOODS_IDS } from '../components/Assets';
import { assetName, buildingDefinition } from '../game/definitions';
import { goodsIn } from '../game/stores';
import { useAct, usePlay } from '../state/play';
import { Group } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Quantity } from '../ui/Quantity';

/** What a new limit begins with, as a part of everything that fits. */
const FIRST_SHARE = 0.1;

/** How much of each item a store takes, so that no single one fills it (spec 8.9). */
export function ItemLimits({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  /** Until it is saved. */
  const [draft, setDraft] = useState<Record<string, number> | null>(null);
  const capacity = buildingDefinition(building.buildingType)?.storage?.capacity ?? 0;
  const limits = draft ?? building.itemLimits;
  const limited = GOODS_IDS.filter((id) => limits[id] !== undefined);
  const held = goodsIn(building);
  const others = GOODS_IDS.filter((id) => limits[id] === undefined).sort(
    (a, b) => (held[b] ?? 0) - (held[a] ?? 0),
  );
  const without = (id: string) =>
    Object.fromEntries(Object.entries(limits).filter(([other]) => other !== id));
  return (
    <Group
      title="Limits"
      hint="Nothing brings more of an item here than its limit, by hand, by convoy or by itself. What is here already stays."
      aside={limited.length > 0 && <span className="number">{limited.length}</span>}
    >
      {limited.length > 0 && (
        <ul className="amount-rows">
          {limited.map((id) => (
            <li key={id}>
              <AssetIcon id={id} />
              <span className={(held[id] ?? 0) >= limits[id]! ? 'line-text warn' : 'line-text'}>
                {assetName(id)}
              </span>
              <Quantity
                label={`Limit of ${assetName(id).toLowerCase()}`}
                value={limits[id]!}
                max={capacity}
                slider={false}
                shares={false}
                onChange={(n) => setDraft({ ...limits, [id]: n })}
              />
              <button
                type="button"
                className="icon-btn small"
                aria-label={`No limit for ${assetName(id).toLowerCase()}`}
                onClick={() => setDraft(without(id))}
              >
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <select
        value=""
        aria-label="Limit an item"
        onChange={(e) =>
          setDraft({
            ...limits,
            [e.target.value]: Math.max(
              held[e.target.value] ?? 0,
              Math.round(capacity * FIRST_SHARE),
            ),
          })
        }
      >
        <option value="" disabled>
          Limit an item…
        </option>
        {others.map((id) => (
          <option key={id} value={id}>
            {assetName(id)}
          </option>
        ))}
      </select>
      {draft && (
        <div className="row">
          <button
            type="button"
            className="btn primary small"
            disabled={busy}
            onClick={() =>
              act(async () => {
                await game.setLogistics(building.id, { itemLimits: draft });
                setDraft(null);
              })
            }
          >
            Save limits
          </button>
          <button type="button" className="btn small" onClick={() => setDraft(null)}>
            Cancel
          </button>
        </div>
      )}
    </Group>
  );
}
