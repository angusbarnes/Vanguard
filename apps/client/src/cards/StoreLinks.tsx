import { canLink, distanceBetween, linkRefusal, type StoreLink } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { definitions } from '../game/definitions';
import { placeName, warehousesOf } from '../game/stores';
import { useAct, usePlay } from '../state/play';
import { Group } from '../ui/controls';

/** The stores that a building delivers to and draws from (spec 8.14), if it could have any. */
export function StoreLinks({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  const site = { tileX: building.x, tileY: building.y };
  const storesFor = (link: StoreLink) =>
    canLink(definitions, building.buildingType, link)
      ? warehousesOf(game.ownBuildings)
          .filter((s) => {
            const store = { id: s.id, buildingType: s.buildingType, tileX: s.x, tileY: s.y };
            return linkRefusal(definitions, site, store, link) === null;
          })
          .sort((a, b) => distanceBetween(a, building) - distanceBetween(b, building))
      : [];
  const [takers, givers] = [storesFor('deliver'), storesFor('draw')];
  if (takers.length + givers.length === 0) return null;
  const choice = (
    label: string,
    stores: readonly OwnedBuilding[],
    value: string | null,
    choose: (id: string | null) => Promise<void>,
  ) => {
    const chosen = stores.find((s) => s.id === value);
    return (
      stores.length > 0 && (
        <label className="field">
          {label}
          <select
            value={value ?? ''}
            disabled={busy}
            onChange={(e) => act(() => choose(e.target.value || null))}
          >
            <option value="">Automatic</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {placeName(s)}
              </option>
            ))}
          </select>
          {chosen?.damagedAt && <span className="warn">Damaged: nothing goes in or out</span>}
          {label === DELIVER && chosen?.freeSpace === 0 && <span className="warn">Full</span>}
        </label>
      )
    );
  };
  return (
    <Group
      title="Stores"
      hint={`Choose a store within ${definitions.config.storeLinkRange} tiles to use that one and no other. What does not fit there waits here. Automatic leaves it to your capital and the warehouses nearby.`}
    >
      <div className="fields">
        {choice(DELIVER, takers, building.deliverToId, (deliverToId) =>
          game.setLinks(building.id, { deliverToId }),
        )}
        {choice('Draw from', givers, building.drawFromId, (drawFromId) =>
          game.setLinks(building.id, { drawFromId }),
        )}
      </div>
    </Group>
  );
}
const DELIVER = 'Deliver to';
