import { useState, type ReactNode } from 'react';
import { canSchedule, lacksRoomFor, roomFor } from '@vanguard/game-engine';
import { AssetIcon, GOODS_IDS } from '../components/Assets';
import { totalOf } from '../game/contents';
import { armiesBeside } from '../game/escorts';
import { assetName, definitions } from '../game/definitions';
import { formatDuration, minutesToMs } from '../game/format';
import { HOURS, USUAL_MINUTES } from '../dialogs/ScheduleDialog';
import { refusalOf } from '../game/placement';
import { routeBetween, shipAlong } from '../game/shipping';
import { ConvoyJourney } from '../components/ConvoyJourney';
import { describeRoom, takers, type Store } from '../game/stores';
import { useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Empty, Failure, Segmented } from '../ui/controls';
import { useDropTarget } from '../ui/dnd';
import { Icon } from '../ui/Icon';
import { Quantity } from '../ui/Quantity';
import { Slot } from '../ui/Slot';

const THERE = 'cargo';

/**
 * Sends goods from one store to another. The player only says what goes where;
 * whether it is carried at once or needs a convoy follows from the places.
 * The same load can go again and again, by a schedule (spec 8.15).
 */
export function ShipTab() {
  const { game } = usePlay();
  const { shipment, setShipment, startPlacing, setDialog } = useUi();
  const [escortId, setEscortId] = useState('');
  const [when, setWhen] = useState<'once' | 'repeat'>('once');
  const [minutes, setMinutes] = useState(USUAL_MINUTES);
  const now = useNow();
  const { busy, error, run } = useCommand();
  const [active, setActive] = useState<string | null>(Object.keys(shipment.goods)[0] ?? null);
  const stores = game.stores;
  const from = stores.find((s) => s.id === shipment.from) ?? stores[0]!;
  const others = takers(stores).filter((s) => s.id !== from.id);
  const to = others.find((s) => s.id === shipment.to) ?? others[0];
  if (!to) {
    const warehouse = [...definitions.buildings.values()].find(
      (d) => d.storage && !d.storage.lootOnly,
    );
    const refusal = warehouse && refusalOf(warehouse, game);
    return (
      <Empty icon="stores">
        You have one store, so there is nowhere to send goods. A warehouse keeps goods away from
        your capital, and can collect from the buildings around it and supply them.
        {refusal && ` ${refusal}.`}
        {warehouse && !refusal && (
          <button type="button" className="btn primary" onClick={() => startPlacing(warehouse.id)}>
            Build a {warehouse.name.toLowerCase()}
          </button>
        )}
      </Empty>
    );
  }

  const trophies = game.trophies.filter((t) => (t.buildingId ?? '') === from.id);
  const chosenTrophies = trophies.filter((t) => shipment.trophyIds.includes(t.instanceId));
  /** Never more than there still is. */
  const goods = Object.fromEntries(
    Object.entries(shipment.goods)
      .map(([id, n]) => [id, Math.min(n, from.goods[id] ?? 0)] as const)
      .filter(([, n]) => n > 0),
  );
  const size = totalOf(goods) + chosenTrophies.length;
  /** How many of something can go, besides the rest of the load. */
  const most = (id: string) =>
    Math.min(
      from.goods[id] ?? 0,
      to.room.of === 'everything'
        ? Math.max(0, Math.min(roomFor(to.room, id), to.room.free - size + (goods[id] ?? 0)))
        : roomFor(to.room, id),
    );
  const full = lacksRoomFor(goods, to.room);
  const tooMuch = full !== null || (to.room.of === 'everything' && size > to.room.free);
  const route = routeBetween(game, from.id, to.id, now);
  const escorts = route?.by === 'convoy' ? armiesBeside(game, route.fromBuildingId, now) : [];
  const escort = escorts.find((a) => a.id === escortId);
  const building = (id: string) => game.ownBuildings.find((b) => b.id === id)!;
  const typeOf = (id: string) => game.ownBuildings.find((b) => b.id === id)?.buildingType ?? '';
  const repeats = when === 'repeat';
  /** The store that is too small for a schedule, if one is. */
  const tooSmall = !canSchedule(definitions, typeOf(from.id), 'from')
    ? from
    : !canSchedule(definitions, typeOf(to.id), 'to')
      ? to
      : null;
  const hasGoods = Object.keys(goods).length > 0;
  const set = (id: string, n: number) => {
    const next = { ...goods, [id]: n };
    if (n === 0) delete next[id];
    setShipment({ goods: next });
  };
  /** As much as fits. */
  const load = (id: string) => {
    set(id, most(id));
    setActive(id);
  };
  const toggleTrophy = (id: string) =>
    setShipment({
      trophyIds: shipment.trophyIds.includes(id)
        ? shipment.trophyIds.filter((t) => t !== id)
        : [...shipment.trophyIds, id],
    });
  const held = GOODS_IDS.filter((id) => (from.goods[id] ?? 0) > 0);
  const activeId = active !== null && held.includes(active) ? active : null;

  const send = () =>
    run(async () => {
      if (!route) return;
      const cargo = { goods, trophyIds: chosenTrophies.map((t) => t.instanceId) };
      await shipAlong(game, route, cargo, escort?.id);
      setShipment({ goods: {}, trophyIds: [] });
      setActive(null);
      game.notify(
        route.by === 'hand'
          ? `Moved ${size.toLocaleString()} to ${to.name}.`
          : `A convoy is on its way to ${to.name}.`,
      );
    });

  const startSchedule = () =>
    run(async () => {
      await game.saveSchedule(null, {
        fromBuildingId: from.id,
        toBuildingId: to.id,
        goods: Object.fromEntries(
          Object.entries(goods).map(([id, amount]) => [id, { amount, keep: 0 }]),
        ),
        intervalMinutes: minutes,
        paused: false,
        escortArmyId: null,
      });
      setShipment({ goods: {}, trophyIds: [] });
      setActive(null);
      setWhen('once');
      game.notify(
        `A convoy leaves for ${to.name} every ${formatDuration(minutesToMs(minutes))} from now on.`,
      );
    });

  return (
    <div className="ship">
      <div className="sides">
        <StoreChoice
          label="From"
          stores={stores}
          value={from}
          onChange={(id) =>
            setShipment({
              from: id,
              to: id === to.id && !from.lootOnly ? from.id : to.id,
              goods: {},
              trophyIds: [],
            })
          }
        />
        <button
          type="button"
          className="icon-btn"
          title="The other way round"
          aria-label="The other way round"
          disabled={from.lootOnly}
          onClick={() => setShipment({ from: to.id, to: from.id, goods: {}, trophyIds: [] })}
        >
          <Icon name="swap" />
        </button>
        <StoreChoice
          label="To"
          stores={others}
          value={to}
          onChange={(id) => setShipment({ from: from.id, to: id })}
        />
      </div>
      <div className="holds">
        <Hold
          title="In store"
          side={from.id}
          onDrop={(id) => {
            if (goods[id]) set(id, 0);
            else if (shipment.trophyIds.includes(id)) toggleTrophy(id);
          }}
        >
          {held.map((id) => {
            const left = (from.goods[id] ?? 0) - (goods[id] ?? 0);
            return (
              <Slot
                key={id}
                id={id}
                name={assetName(id)}
                count={left}
                empty={left === 0}
                selected={id === activeId}
                hint="Press to choose how many, or drag to take all"
                drag={{ kind: 'goods', source: from.id }}
                onClick={() => {
                  if (!goods[id]) set(id, Math.min(1, most(id)));
                  setActive(id);
                }}
                onDoubleClick={() => load(id)}
              />
            );
          })}
          {trophies
            .filter((t) => !chosenTrophies.includes(t))
            .map((t) => (
              <Slot
                key={t.instanceId}
                id={t.assetId}
                name={t.battleName}
                hint={t.summary}
                drag={{ kind: 'trophy', source: from.id, id: t.instanceId }}
                onClick={() => toggleTrophy(t.instanceId)}
              />
            ))}
          {held.length + trophies.length === 0 && <p className="muted">There is nothing here.</p>}
        </Hold>
        <Hold
          title="To send"
          side={THERE}
          onDrop={(id) => (from.goods[id] ? load(id) : toggleTrophy(id))}
        >
          {GOODS_IDS.filter((id) => goods[id]).map((id) => (
            <Slot
              key={id}
              id={id}
              name={assetName(id)}
              count={goods[id] ?? 0}
              selected={id === activeId}
              drag={{ kind: 'goods', source: THERE }}
              onClick={() => setActive(id)}
            />
          ))}
          {chosenTrophies.map((t) => (
            <Slot
              key={t.instanceId}
              id={t.assetId}
              name={t.battleName}
              hint={t.summary}
              drag={{ kind: 'trophy', source: THERE, id: t.instanceId }}
              onClick={() => toggleTrophy(t.instanceId)}
            />
          ))}
          {size === 0 && (
            <p className="muted">Press goods to choose how many, or drag them here.</p>
          )}
        </Hold>
      </div>
      <footer className="window-footer">
        {activeId && (
          <div className="amount-editor">
            <AssetIcon id={activeId} size={32} />
            <div>
              <strong>{assetName(activeId)}</strong>
              <Quantity
                key={activeId}
                label={assetName(activeId)}
                value={goods[activeId] ?? 0}
                max={from.goods[activeId] ?? 0}
                onChange={(n) => set(activeId, n)}
              />
            </div>
          </div>
        )}
        <div className="ship-when">
          <Segmented
            label="How often"
            value={when}
            options={[
              { id: 'once', label: 'Once' },
              { id: 'repeat', label: 'On a schedule' },
            ]}
            onChange={setWhen}
          />
          {repeats && !tooSmall && (
            <label className="with-icon">
              Every
              <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                {HOURS.map((h) => (
                  <option key={h} value={h * 60}>
                    {formatDuration(minutesToMs(h * 60))}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="dialog-summary">
          <Failure message={error} />
          {!repeats && escorts.length > 0 && (
            <label className="field">
              Escort
              <select value={escort?.id ?? ''} onChange={(e) => setEscortId(e.target.value)}>
                <option value="">None</option>
                {escorts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}: {a.size.toLocaleString()} units
                  </option>
                ))}
              </select>
            </label>
          )}
          {!(repeats && tooSmall) && (
            <span className="with-icon">
              <Icon name={route?.by === 'hand' ? 'collect' : 'convoy'} size={18} />
              {!route ? (
                'There is no way between these stores.'
              ) : route.by === 'hand' ? (
                'Carried over at once'
              ) : (
                <ConvoyJourney
                  from={building(route.fromBuildingId)}
                  to={building(route.toBuildingId)}
                >
                  {(time) => `By convoy, ${time}. Others can raid it.`}
                </ConvoyJourney>
              )}
            </span>
          )}
          {repeats ? (
            tooSmall ? (
              <span className="warn">
                Schedules go between stores for{' '}
                {definitions.config.convoy.scheduleMinCapacity.toLocaleString()} goods or more.{' '}
                {tooSmall.name} cannot have one.
              </span>
            ) : (
              <span className="muted">
                As much of this as there is, and as fits.
                {chosenTrophies.length > 0 && ' Trophies do not go along.'}
              </span>
            )
          ) : tooMuch ? (
            <span className="warn">{refusal(to, full)}</span>
          ) : (
            <span className="muted">{describeRoom(to, activeId ?? undefined)}</span>
          )}
        </div>
        {repeats ? (
          <>
            <button
              type="button"
              className="btn"
              disabled={tooSmall !== null}
              title="More than there is now, what stays behind, and an escort"
              onClick={() =>
                setDialog({
                  kind: 'schedule',
                  id: null,
                  start: { from: from.id, to: to.id, goods, minutes },
                })
              }
            >
              More options
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={busy || tooSmall !== null || !hasGoods}
              onClick={startSchedule}
            >
              <Icon name="clock" size={16} />
              Start schedule
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn primary"
            disabled={busy || !route || size === 0 || tooMuch}
            onClick={send}
          >
            {route?.by === 'hand' ? 'Move' : 'Send'} {size > 0 && size.toLocaleString()}
          </button>
        )}
      </footer>
    </div>
  );
}

function StoreChoice({
  label,
  stores,
  value,
  onChange,
}: {
  label: string;
  stores: readonly Store[];
  value: Store;
  onChange: (id: string) => void;
}) {
  return (
    <label className="side">
      <small>{label}</small>
      <select value={value.id} onChange={(e) => onChange(e.target.value)}>
        {stores.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <span className="muted">{describeRoom(value)}</span>
    </label>
  );
}

function Hold({
  title,
  side,
  onDrop,
  children,
}: {
  title: string;
  /** The source of what is in it. */
  side: string;
  onDrop: (id: string) => void;
  children: ReactNode;
}) {
  const drop = useDropTarget({
    accepts: (item) => item.kind !== 'unit' && item.source !== side,
    onDrop: (item) => onDrop(item.id),
  });
  return (
    <section className={`hold ${drop.state}`} aria-label={title} {...drop.props}>
      <h3>{title}</h3>
      <div className="slot-grid roomy">{children}</div>
    </section>
  );
}

/** Why a load does not fit. `assetId` is what there is too much of, if it has a limit of its own. */
function refusal(to: Store, assetId: string | null): string {
  if (to.room.of === 'everything') {
    if (to.room.free === 0) return `${to.name} is full.`;
    const room = assetId === null ? to.room.free : roomFor(to.room, assetId);
    if (assetId === null || room === to.room.free) return `${describeRoom(to)}, and no more.`;
    const item = assetName(assetId).toLowerCase();
    return `Your limit there leaves room for ${room.toLocaleString()} ${item}.`;
  }
  if (assetId === null) return '';
  const room = roomFor(to.room, assetId);
  const item = assetName(assetId).toLowerCase();
  return room === 0
    ? `The main inventory is full of ${item}.`
    : `There is only room for ${room.toLocaleString()} ${item}.`;
}
