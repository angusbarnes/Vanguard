import { useState } from 'react';
import { recipesFor, roomFor } from '@vanguard/game-engine';
import { AssetIcon, GOODS_IDS } from '../components/Assets';
import { describeRoom, isFull, isServedBy, warehousesOf, type Store } from '../game/stores';
import {
  assetName,
  buildingDefinition,
  buildingName,
  definitions,
  RESOURCE_IDS,
} from '../game/definitions';
import { formatRate } from '../game/format';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';
import type { GameState } from '../state/useGame';
import { Chips, Empty, Meter } from '../ui/controls';
import { useDropTarget, type DragItem } from '../ui/dnd';
import { Icon } from '../ui/Icon';
import { Slot } from '../ui/Slot';

/** All stores together. */
const EVERYWHERE = 'everywhere';
type Filter = 'all' | 'raw' | 'made';

/**
 * Everything the player has, by store, and nothing that they do not have. Goods
 * are slots: press one to see where it is and what to do with it, or drag it
 * onto another store to send it there.
 */
export function GoodsTab() {
  const { game } = usePlay();
  const { item, setItem } = useUi();
  const [storeId, setStoreId] = useState(EVERYWHERE);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const stores = game.stores;
  const store = stores.find((s) => s.id === storeId);
  const goods = store?.goods ?? game.holdings;

  const wanted = search.trim().toLowerCase();
  const raw = new Set(RESOURCE_IDS);
  const held = GOODS_IDS.filter((id) => (goods[id] ?? 0) > 0);
  const ids = held.filter((id) => {
    if (wanted) return assetName(id).toLowerCase().includes(wanted);
    return filter === 'all' || raw.has(id) === (filter === 'raw');
  });
  /** What is dragged out of all stores together comes from the one that has the most. */
  const sourceOf = (id: string) =>
    store?.id ??
    stores.reduce((best, s) => ((s.goods[id] ?? 0) > (best.goods[id] ?? 0) ? s : best)).id;

  return (
    <div className="stores">
      {stores.length > 1 && (
        <ul className="store-list" aria-label="Stores">
          <li>
            <button
              type="button"
              className="store"
              aria-pressed={!store}
              onClick={() => setStoreId(EVERYWHERE)}
            >
              <span className="store-name">Everything</span>
              <span className="muted">{stores.length} stores</span>
            </button>
          </li>
          {stores.map((s) => (
            <StoreEntry
              key={s.id}
              store={s}
              selected={s.id === store?.id}
              onSelect={() => setStoreId(s.id)}
            />
          ))}
        </ul>
      )}
      <div className="store-goods">
        <div className="toolbar">
          <label className="search">
            <Icon name="search" size={16} />
            <input
              type="search"
              value={search}
              placeholder="Search"
              aria-label="Search goods"
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <Chips
            label="Show"
            value={filter}
            options={[
              { id: 'all', label: 'All' },
              { id: 'raw', label: 'Raw' },
              { id: 'made', label: 'Made' },
            ]}
            onChange={(f) => {
              setFilter(f);
              setSearch('');
            }}
          />
        </div>
        {ids.length === 0 ? (
          <Empty icon="stores">
            {held.length === 0
              ? store
                ? 'This store is empty.'
                : 'You have no goods yet.'
              : wanted
                ? 'You have nothing called that.'
                : `There are no ${filter === 'raw' ? 'raw materials' : 'made goods'} here.`}
          </Empty>
        ) : (
          <div className="slot-grid roomy">
            {ids.map((id) => {
              const source = sourceOf(id);
              return (
                <Slot
                  key={id}
                  id={id}
                  name={assetName(id)}
                  count={goods[id] ?? 0}
                  selected={id === item}
                  {...(store?.room.of === 'each' && { fill: (goods[id] ?? 0) / store.room.limit })}
                  {...(stores.length > 1 && { drag: { kind: 'goods', source } })}
                  {...(game.pinned.pins.includes(id) && { badge: <Icon name="pin" size={12} /> })}
                  onClick={() => setItem(id === item ? null : id)}
                />
              );
            })}
          </div>
        )}
      </div>
      {item && <ItemDetails key={item} id={item} stores={stores} />}
    </div>
  );
}

function StoreEntry({
  store,
  selected,
  onSelect,
}: {
  store: Store;
  selected: boolean;
  onSelect: () => void;
}) {
  const { game } = usePlay();
  const { ship } = useUi();
  const building = game.ownBuildings.find((b) => b.id === store.id);
  const capacity = building && buildingDefinition(building.buildingType)?.storage?.capacity;
  const drop = useDropTarget({
    accepts: (dragged: DragItem) =>
      dragged.kind === 'goods' && dragged.source !== store.id && !store.lootOnly,
    onDrop: ({ id, source }) => {
      const from = game.stores.find((s) => s.id === source);
      const n = Math.min(from?.goods[id] ?? 0, roomFor(store.room, id));
      ship({ from: source, to: store.id, goods: n > 0 ? { [id]: n } : {} });
    },
  });
  return (
    <li>
      <button
        type="button"
        className={`store ${drop.state}`}
        aria-pressed={selected}
        onClick={onSelect}
        {...drop.props}
      >
        <span className="store-name">{store.name}</span>
        {capacity && store.room.of === 'everything' && (
          <Meter
            label="Filled"
            value={(capacity - store.room.free) / capacity}
            tone={store.room.free === 0 ? 'warn' : 'normal'}
          />
        )}
        <span className="muted">
          {store.lootOnly && store.room.of === 'everything'
            ? `Loot, room for ${store.room.free.toLocaleString()}`
            : describeRoom(store)}
        </span>
      </button>
    </li>
  );
}

/** What a player gets of something each hour, from buildings that produce by themselves. */
function incomeOf(game: GameState, id: string): number {
  let perHour = 0;
  for (const b of game.ownBuildings) {
    if (b.status !== 'active' || b.damagedAt) continue;
    if (b.production?.assetId === id) perHour += b.production.ratePerHour;
    perHour += (buildingDefinition(b.buildingType)?.incomePerDay?.[id] ?? 0) / 24;
  }
  return perHour;
}

/** Where the goods are, where they come from and what they are for. */
function ItemDetails({ id, stores }: { id: string; stores: readonly Store[] }) {
  const { game } = usePlay();
  const { setItem, ship, open } = useUi();
  const income = incomeOf(game, id);
  const pinned = game.pinned.pins.includes(id);
  const holding = stores.filter((s) => (s.goods[id] ?? 0) > 0);
  const recipes = [...definitions.recipes.values()];
  const names = (list: typeof recipes) => list.map((r) => r.name.toLowerCase()).join(', ');
  const usedBy = recipes.filter((r) => r.inputs[id]);
  const makers = [...definitions.buildings.values()].filter((b) =>
    recipesFor(definitions, b.id).some((r) => r.outputs[id]),
  );
  /** To the warehouse nearest to a capital from the main inventory, and the other way round. */
  const partner = (from: Store): string | null => {
    if (from.id) return '';
    const warehouses = warehousesOf(game.ownBuildings).filter(
      (b) => !buildingDefinition(b.buildingType)?.storage?.lootOnly,
    );
    const near = warehouses.find((w) =>
      game.ownBuildings.some(
        (c) => buildingDefinition(c.buildingType)?.effects && isServedBy(c, w),
      ),
    );
    return (near ?? warehouses[0])?.id ?? null;
  };
  return (
    <section className="item-details" aria-label={assetName(id)}>
      <header>
        <AssetIcon id={id} size={48} />
        <div>
          <h3>{assetName(id)}</h3>
          <span className="number">
            {(game.holdings[id] ?? 0).toLocaleString()}
            {income !== 0 && <span className="gain"> {formatRate(income)}/h</span>}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close details"
          onClick={() => setItem(null)}
        >
          <Icon name="close" size={18} />
        </button>
      </header>
      {stores.length > 1 && holding.length > 0 && (
        <ul className="facts">
          {holding.map((s) => (
            <li key={s.id}>
              <span>{s.name}</span>
              <span className="number">
                {(s.goods[id] ?? 0).toLocaleString()}
                {s.room.of === 'each' && ` / ${s.room.limit.toLocaleString()}`}
              </span>
              <button
                type="button"
                className="btn small"
                onClick={() => ship({ from: s.id, to: partner(s), goods: { [id]: 1 } })}
              >
                Ship
              </button>
            </li>
          ))}
        </ul>
      )}
      {isFull(stores, id) && (
        <p className="warn">
          The main inventory is full of this. More of it stays in your buildings, and income is
          lost.
        </p>
      )}
      {makers.length > 0 && (
        <p>
          <span className="muted">Made in</span>{' '}
          {makers.map((b) => buildingName(b.id).toLowerCase()).join(', ')}
        </p>
      )}
      {usedBy.length > 0 && (
        <p>
          <span className="muted">Used for</span> {names(usedBy)}
        </p>
      )}
      <div className="row">
        <button
          type="button"
          className="btn small"
          aria-pressed={pinned}
          title="Pinned goods are in the bar at the top"
          onClick={() => game.pinned.toggle(id)}
        >
          <Icon name="pin" size={16} />
          {pinned ? 'Unpin' : 'Pin'}
        </button>
        {game.market.some((l) => l.assetId === id) && (
          <button type="button" className="btn small" onClick={() => open('trade', 'market')}>
            <Icon name="trade" size={16} />
            Market
          </button>
        )}
      </div>
    </section>
  );
}
