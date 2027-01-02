import { useState } from 'react';
import { canSchedule } from '@vanguard/game-engine';
import type { ConvoySchedule } from '@vanguard/shared';
import { AssetIcon, GOODS_IDS } from '../components/Assets';
import { ConvoyJourney } from '../components/ConvoyJourney';
import { ownArmies } from '../game/armies';
import { assetName, definitions } from '../game/definitions';
import { formatDuration, minutesToMs } from '../game/format';
import { goodsIn, placeName, warehousesOf } from '../game/stores';
import { usePlay } from '../state/play';
import { useUi, type ScheduleStart } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Empty, Failure } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Quantity } from '../ui/Quantity';
import { Dialog } from '../ui/Window';

/** Between two convoys of a schedule, in game time. */
export const HOURS = [1, 2, 3, 4, 6, 8, 12, 24, 48, 72, 168];
export const USUAL_MINUTES = 6 * 60;
const FIRST_AMOUNT = 1000;

/** A new convoy schedule, or one to change (spec 8.15). */
export function ScheduleDialog({
  id,
  start,
}: {
  id: string | null;
  start?: ScheduleStart | undefined;
}) {
  const { game } = usePlay();
  const { setDialog } = useUi();
  const existing = game.schedules.find((s) => s.id === id);
  const close = () => setDialog(null);
  if (id !== null && !existing) {
    return (
      <Dialog title="Convoy schedule" onClose={close}>
        <p>That is no longer there.</p>
      </Dialog>
    );
  }
  return <ScheduleForm existing={existing} start={start} onClose={close} />;
}

function ScheduleForm({
  existing,
  start,
  onClose,
}: {
  existing: ConvoySchedule | undefined;
  start: ScheduleStart | undefined;
  onClose: () => void;
}) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const stores = warehousesOf(game.ownBuildings);
  const senders = stores.filter((s) => canSchedule(definitions, s.buildingType, 'from'));
  const takers = stores.filter((s) => canSchedule(definitions, s.buildingType, 'to'));
  const [fromId, setFromId] = useState(existing?.fromBuildingId ?? start?.from ?? '');
  const [toId, setToId] = useState(existing?.toBuildingId ?? start?.to ?? '');
  const [minutes, setMinutes] = useState(
    existing?.intervalMinutes ?? start?.minutes ?? USUAL_MINUTES,
  );
  const [escortId, setEscortId] = useState(existing?.escortArmyId ?? '');
  const [goods, setGoods] = useState<ConvoySchedule['goods']>(
    existing?.goods ??
      Object.fromEntries(
        Object.entries(start?.goods ?? {}).map(([id, amount]) => [id, { amount, keep: 0 }]),
      ),
  );

  const from = senders.find((s) => s.id === fromId) ?? senders[0];
  const others = takers.filter((s) => s.id !== from?.id);
  const to = others.find((s) => s.id === toId) ?? others[0];
  const capacity = definitions.config.convoy.scheduleMinCapacity;
  const title = existing ? 'Change the schedule' : 'New convoy schedule';
  if (!from || !to) {
    return (
      <Dialog title={title} onClose={onClose}>
        <Empty icon="convoy">
          Scheduled convoys go between two storage buildings for {capacity.toLocaleString()} goods
          or more, such as warehouses.
        </Empty>
      </Dialog>
    );
  }

  const held = goodsIn(from);
  const chosen = GOODS_IDS.filter((id) => goods[id]);
  const more = GOODS_IDS.filter((id) => !goods[id]).sort((a, b) => (held[b] ?? 0) - (held[a] ?? 0));
  const change = (id: string, next: Partial<ConvoySchedule['goods'][string]>) =>
    setGoods({ ...goods, [id]: { ...(goods[id] ?? { amount: 1, keep: 0 }), ...next } });
  const taken = new Set(
    game.schedules.filter((s) => s.id !== existing?.id).map((s) => s.escortArmyId),
  );
  const escorts = ownArmies(game.armies).filter(({ army }) => !taken.has(army.id));
  const intervals = [...new Set([...HOURS.map((h) => h * 60), minutes])].sort((a, b) => a - b);

  const save = (paused: boolean) =>
    run(async () => {
      await game.saveSchedule(existing?.id ?? null, {
        fromBuildingId: from.id,
        toBuildingId: to.id,
        goods,
        intervalMinutes: minutes,
        paused,
        escortArmyId: escorts.some(({ army }) => army.id === escortId) ? escortId : null,
      });
      onClose();
    });
  return (
    <Dialog
      title={title}
      hint="A convoy leaves each time with as much as there is, up to these amounts, and as far as there is room. It waits for the one before to arrive. Every schedule counts as one of your convoys, also while it is paused."
      onClose={onClose}
      footer={
        <>
          <div className="dialog-summary">
            <Failure message={error} />
            <span className="muted">
              <ConvoyJourney key={`${from.id}:${to.id}`} from={from} to={to}>
                {(time) => `${time} on the road${escortId ? ', or longer with a slow escort' : ''}`}
              </ConvoyJourney>
            </span>
          </div>
          {existing && (
            <button
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await game.deleteSchedule(existing.id);
                  onClose();
                })
              }
            >
              End it
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={busy || chosen.length === 0}
            onClick={() => save(existing?.paused ?? false)}
          >
            {existing ? 'Save' : 'Start'}
          </button>
        </>
      }
    >
      <div className="fields">
        <label className="field">
          From
          <select value={from.id} onChange={(e) => setFromId(e.target.value)}>
            {senders.map((s) => (
              <option key={s.id} value={s.id}>
                {placeName(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          To
          <select value={to.id} onChange={(e) => setToId(e.target.value)}>
            {others.map((s) => (
              <option key={s.id} value={s.id}>
                {placeName(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Every
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {intervals.map((m) => (
              <option key={m} value={m}>
                {formatDuration(minutesToMs(m))}
              </option>
            ))}
          </select>
        </label>
        {(escorts.length > 0 || escortId) && (
          <label className="field">
            Escort
            <select value={escortId} onChange={(e) => setEscortId(e.target.value)}>
              <option value="">None</option>
              {escorts.map(({ army }) => (
                <option key={army.id} value={army.id}>
                  {army.name}: {army.size.toLocaleString()} units
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {escortId && (
        <p className="muted">
          The army goes along and walks back. The next convoy does not leave without it.
        </p>
      )}
      <ul className="schedule-goods">
        {chosen.map((id) => (
          <li key={id}>
            <header>
              <AssetIcon id={id} />
              <strong>{assetName(id)}</strong>
              <span className="muted">{(held[id] ?? 0).toLocaleString()} there now</span>
              <button
                type="button"
                className="icon-btn small"
                aria-label={`Without ${assetName(id).toLowerCase()}`}
                onClick={() =>
                  setGoods(Object.fromEntries(Object.entries(goods).filter(([g]) => g !== id)))
                }
              >
                <Icon name="close" size={16} />
              </button>
            </header>
            <div className="fields">
              <div className="field">
                Send up to
                <Quantity
                  label={`${assetName(id)} to send`}
                  value={goods[id]!.amount}
                  min={1}
                  max={MOST}
                  slider={false}
                  shares={false}
                  onChange={(amount) => change(id, { amount })}
                />
              </div>
              <div className="field">
                Always leave
                <Quantity
                  label={`${assetName(id)} to leave behind`}
                  value={goods[id]!.keep}
                  max={MOST}
                  slider={false}
                  shares={false}
                  onChange={(keep) => change(id, { keep })}
                />
              </div>
            </div>
          </li>
        ))}
      </ul>
      <select
        value=""
        aria-label="Add goods"
        onChange={(e) => change(e.target.value, { amount: FIRST_AMOUNT })}
      >
        <option value="" disabled>
          Add goods…
        </option>
        {more.map((id) => (
          <option key={id} value={id}>
            {assetName(id)}
            {held[id] ? ` (${held[id].toLocaleString()})` : ''}
          </option>
        ))}
      </select>
    </Dialog>
  );
}

/** As much as the largest store holds. */
const MOST = Math.max(...[...definitions.buildings.values()].map((b) => b.storage?.capacity ?? 0));
