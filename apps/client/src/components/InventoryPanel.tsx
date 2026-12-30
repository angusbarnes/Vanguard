import type { GameClock } from '@vanguard/game-engine';
import type { TileCoordinate } from '../game/bridge';
import { contentsNow } from '../game/contents';
import { assetName, ITEM_IDS, RESOURCE_IDS } from '../game/definitions';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import type { PinnedResources } from '../state/usePinnedResources';
import { AssetIcon } from './Assets';
import { BuildingsTab } from './BuildingsTab';
import { HistoryTab } from './HistoryTab';
import { Panel } from './Panel';
import { UnitsTab } from './UnitsTab';

const TABS = [
  { id: 'resources', label: 'Resources' },
  { id: 'buildings', label: 'Buildings' },
  { id: 'units', label: 'Units' },
  { id: 'history', label: 'History' },
] as const;
export type InventoryTab = (typeof TABS)[number]['id'];

/** Everything the player owns, by kind, and how it got there. */
export function InventoryPanel({
  game,
  tab,
  onSelectTab,
  pinned,
  onShowTile,
  onShowArmy,
  onClose,
}: {
  game: GameState;
  tab: InventoryTab;
  onSelectTab: (tab: InventoryTab) => void;
  pinned: PinnedResources;
  onShowTile: (tile: TileCoordinate) => void;
  onShowArmy: (id: string) => void;
  onClose: () => void;
}) {
  const { clock } = game;
  return (
    <Panel title="Inventory" onClose={onClose}>
      <div className="tabs" role="tablist" aria-label="Inventory">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`inventory-tab-${t.id}`}
            aria-controls="inventory-content"
            aria-selected={t.id === tab}
            className={t.id === tab ? 'tab active' : 'tab'}
            onClick={() => onSelectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="inventory-content" aria-labelledby={`inventory-tab-${tab}`}>
        {tab === 'resources' && clock && <ResourcesTab game={game} clock={clock} pinned={pinned} />}
        {tab === 'buildings' && clock && (
          <BuildingsTab game={game} clock={clock} onShowTile={onShowTile} />
        )}
        {tab === 'units' && (
          <UnitsTab game={game} onShowTile={onShowTile} onShowArmy={onShowArmy} />
        )}
        {tab === 'history' && <HistoryTab balances={game.balances} />}
      </div>
    </Panel>
  );
}

function ResourcesTab({
  game,
  clock,
  pinned,
}: {
  game: GameState;
  clock: GameClock;
  pinned: PinnedResources;
}) {
  const now = useGameTime(clock);
  const { busy, error, run } = useCommand();
  const uncollected: Record<string, number> = {};
  const income: Record<string, number> = {};
  for (const b of game.ownBuildings) {
    if (b.status !== 'active') continue;
    for (const [id, n] of Object.entries(contentsNow(b, now).goods)) {
      uncollected[id] = (uncollected[id] ?? 0) + n;
    }
    const p = b.production;
    if (p) income[p.assetId] = (income[p.assetId] ?? 0) + p.ratePerHour;
  }
  const section = (title: string, ids: readonly string[]) => (
    <>
      <tr>
        <th scope="rowgroup" className="table-section">
          {title}
        </th>
        <th className="numeric">Held</th>
        <th className="numeric">Per hour</th>
        <th className="numeric">Top bar</th>
      </tr>
      {ids.map((id) => (
        <tr key={id}>
          <td>
            <span className="amount">
              <AssetIcon id={id} />
              {assetName(id)}
            </span>
          </td>
          <td className="numeric">{(game.balances[id] ?? 0).toLocaleString()}</td>
          <td className="numeric">{income[id] ? `+${income[id].toLocaleString()}` : '–'}</td>
          <td>
            <button
              type="button"
              className="small pin"
              aria-pressed={pinned.pins.includes(id)}
              aria-label={`Show ${assetName(id)} in the top bar`}
              onClick={() => pinned.toggle(id)}
            >
              {pinned.pins.includes(id) ? 'Pinned' : 'Pin'}
            </button>
          </td>
        </tr>
      ))}
    </>
  );
  return (
    <>
      <table className="data-table">
        <tbody>
          {section('Raw materials', RESOURCE_IDS)}
          {section('Manufactured goods', ITEM_IDS)}
        </tbody>
      </table>
      <button
        type="button"
        className="primary"
        disabled={busy || Object.values(uncollected).every((n) => n === 0)}
        onClick={() => run(() => game.collectAll())}
      >
        Collect all
      </button>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}
