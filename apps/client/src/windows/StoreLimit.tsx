import { useState } from 'react';
import { buildingDefinition, resourceName } from '../game/definitions';
import type { Store } from '../game/stores';
import { useAct, usePlay } from '../state/play';
import { Icon } from '../ui/Icon';
import { Quantity } from '../ui/Quantity';

/** What a new limit begins with, as a part of everything that fits. */
const FIRST_SHARE = 0.25;

/** Whether the player decides how much of each item the store takes (spec 8.9). */
export const canLimit = (store: Store | undefined): store is Store =>
  store?.room.of === 'everything' && !store.lootOnly;

export const limitsOf = (store: Store | undefined): Readonly<Record<string, number>> =>
  (store?.room.of === 'everything' && store.room.limits) || {};

/** The most of one item that one store takes, so that it does not fill the whole store. */
export function StoreLimit({ store, item }: { store: Store; item: string }) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  /** Until it is saved. */
  const [draft, setDraft] = useState<number | null>(null);
  const building = game.ownBuildings.find((b) => b.id === store.id);
  const capacity = building && buildingDefinition(building.buildingType)?.storage?.capacity;
  if (!building || !capacity) return null;
  const { [item]: limit, ...others } = building.itemLimits;
  const value = draft ?? limit;
  const held = store.goods[item] ?? 0;
  const save = (next: number | null) =>
    act(async () => {
      await game.setLogistics(store.id, {
        itemLimits: next === null ? others : { ...others, [item]: next },
      });
      setDraft(null);
    });
  return (
    <section className="store-limit" aria-label={`Limit in ${store.name}`}>
      <div className="between">
        <strong>Limit here</strong>
        {value === undefined ? (
          <button
            type="button"
            className="btn small"
            onClick={() => setDraft(Math.max(held, Math.round(capacity * FIRST_SHARE)))}
          >
            <Icon name="lock" size={16} />
            Set a limit
          </button>
        ) : (
          <span className="muted">of {capacity.toLocaleString()}</span>
        )}
      </div>
      {value === undefined ? (
        <p className="muted">None: it can fill the whole store.</p>
      ) : (
        <>
          <Quantity
            label={`Limit of ${resourceName(item).toLowerCase()}`}
            value={value}
            max={capacity}
            onChange={setDraft}
          />
          {held > value ? (
            <p className="warn">
              What is over the limit stays, but nothing brings more of it until there is less.
            </p>
          ) : (
            value === 0 && <p className="warn">Nothing brings any of it here.</p>
          )}
          <div className="row">
            <button
              type="button"
              className="btn primary small"
              disabled={busy || draft === null || draft === limit}
              onClick={() => save(value)}
            >
              Save limit
            </button>
            {limit === undefined ? (
              <button type="button" className="btn small" onClick={() => setDraft(null)}>
                Cancel
              </button>
            ) : (
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => save(null)}
              >
                Remove limit
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
