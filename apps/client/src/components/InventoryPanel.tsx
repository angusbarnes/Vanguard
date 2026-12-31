import type { GameClock } from '@vanguard/game-engine';
import type { TileCoordinate } from '../game/bridge';
import { contentsNow } from '../game/contents';
import { assetName, buildingDefinition, ITEM_IDS, RESOURCE_IDS } from '../game/definitions';
import { isWarehouse, warehousesOf } from '../game/stores';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { AssetIcon } from './Assets';
import { BuildingsTab } from './BuildingsTab';
import { HistoryTab } from './HistoryTab';
import { Panel } from './Panel';
import { TrophiesTab } from './TrophiesTab';
import { UnitsTab } from './UnitsTab';

const TABS = [
  { id: 'resources', label: 'Resources' },
  { id: 'buildings', label: 'Buildings' },
  { id: 'units', label: 'Units' },
  { id: 'trophies', label: 'Trophies' },
  { id: 'history', label: 'History' },
] as const;
export type InventoryTab = (typeof TABS)[number]['id'];

/** Everything the player owns, by kind, and how it got there. */
export function InventoryPanel({
  game,
  tab,
  onSelectTab,
  onShowTile,
  onShowArmy,
  onShowBattle,
  onClose,
}: {
  game: GameState;
  tab: InventoryTab;
  onSelectTab: (tab: InventoryTab) => void;
  onShowTile: (tile: TileCoordinate) => void;
  onShowArmy: (id: string) => void;
  onShowBattle: (id: string) => void;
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
        {tab === 'resources' && clock && <ResourcesTab game={game} clock={clock} />}
        {tab === 'buildings' && clock && (
          <BuildingsTab game={game} clock={clock} onShowTile={onShowTile} />
        )}
        {tab === 'units' && (
          <UnitsTab game={game} onShowTile={onShowTile} onShowArmy={onShowArmy} />
        )}
        {tab === 'trophies' && (
          <TrophiesTab
            trophies={game.trophies}
            timeline={game.timeline}
            buildings={game.ownBuildings}
            onShowBattle={onShowBattle}
          />
        )}
        {tab === 'history' && <HistoryTab balances={game.balances} timeline={game.timeline} />}
      </div>
    </Panel>
  );
}

function ResourcesTab({ game, clock }: { game: GameState; clock: GameClock }) {
  const { pinned } = game;
  const now = useGameTime(clock);
  const { busy, error, run } = useCommand();
  const uncollected: Record<string, number> = {};
  const income: Record<string, number> = {};
  for (const b of game.ownBuildings) {
    if (b.status !== 'active' || isWarehouse(b)) continue;
    for (const [id, n] of Object.entries(contentsNow(b, now).goods)) {
      uncollected[id] = (uncollected[id] ?? 0) + n;
    }
    const p = b.production;
    if (p) income[p.assetId] = (income[p.assetId] ?? 0) + p.ratePerHour;
    const daily = buildingDefinition(b.buildingType)?.incomePerDay ?? {};
    for (const [id, n] of Object.entries(daily)) income[id] = (income[id] ?? 0) + n / 24;
  }
  const hasWarehouses = warehousesOf(game.ownBuildings).length > 0;
  const section = (title: string, ids: readonly string[]) => (
    <>
      <tr>
        <th scope="rowgroup" className="table-section">
          {title}
        </th>
        <th className="numeric">Held</th>
        {hasWarehouses && <th className="numeric">Warehouses</th>}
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
          {hasWarehouses && (
            <td className="numeric">
              {((game.purse[id] ?? 0) - (game.balances[id] ?? 0)).toLocaleString()}
            </td>
          )}
          <td className="numeric">
            {income[id]
              ? `${income[id] > 0 ? '+' : ''}${income[id].toLocaleString(undefined, { maximumFractionDigits: 1 })}`
              : '–'}
          </td>
          <td>
            <button
              type="button"
              className="small pin"
              aria-pressed={pinned.pins.includes(id)}
              aria-label={`Show ${assetName(id)} in the top bar`}
              onClick={() => pinned.toggle(id)}
            >
              {pinned.pins.includes(id) ? '📍' : '📌'}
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
