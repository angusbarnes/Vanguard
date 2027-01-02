import type { StoreLink } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { definitions } from '../game/definitions';
import { linkableStores, waitsForPlayer } from '../game/links';
import { placeName } from '../game/stores';
import { useAct, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Group } from '../ui/controls';
import { Icon } from '../ui/Icon';

/** The stores that a building delivers to and draws from (spec 8.14), if it could have any. */
export function StoreLinks({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  const { startLinking } = useUi();
  const storesFor = (link: StoreLink) => linkableStores(game.ownBuildings, building, link);
  const [takers, givers] = [storesFor('deliver'), storesFor('draw')];
  const waits = building.status === 'active' && waitsForPlayer(game.ownBuildings, building);
  if (takers.length + givers.length === 0 && !waits) return null;
  const choice = (
    link: StoreLink,
    stores: readonly OwnedBuilding[],
    value: string | null,
    choose: (id: string | null) => Promise<void>,
  ) => {
    const label = link === 'deliver' ? 'Deliver to' : 'Draw from';
    const chosen = stores.find((s) => s.id === value);
    return (
      stores.length > 0 && (
        <div className="field">
          <span>{label}</span>
          <span className={`link-choice ${link}`}>
            <select
              value={value ?? ''}
              aria-label={label}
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
            <button
              type="button"
              className="icon-btn"
              title="Choose on the map"
              aria-label={`${label}: choose on the map`}
              disabled={busy}
              onClick={() => startLinking(building.id, link)}
            >
              <Icon name="target" size={18} />
            </button>
          </span>
          {chosen?.damagedAt && <span className="warn">Damaged: nothing goes in or out</span>}
          {link === 'deliver' && chosen?.freeSpace === 0 && <span className="warn">Full</span>}
        </div>
      )
    );
  };
  return (
    <Group
      title="Stores"
      hint={`Choose a store within ${definitions.config.storeLinkRange} tiles to use that one and no other. What does not fit there waits here. Automatic delivers to warehouses nearby that collect, and draws from your main inventory and those that supply. The map shows a green line to where it delivers, and a red one from where it draws.`}
    >
      {waits && <p className="warn">No store takes its goods now, so they wait here for you.</p>}
      <div className="fields">
        {choice('deliver', takers, building.deliverToId, (deliverToId) =>
          game.setLinks(building.id, { deliverToId }),
        )}
        {choice('draw', givers, building.drawFromId, (drawFromId) =>
          game.setLinks(building.id, { drawFromId }),
        )}
      </div>
    </Group>
  );
}
