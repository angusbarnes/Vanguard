import { canSchedule } from '@vanguard/game-engine';
import type { ConvoySchedule, ScheduleOutcome } from '@vanguard/shared';
import { AmountList } from '../components/Assets';
import { ConvoyLoad, ConvoyProgress, convoyTitle, destinationOf } from '../components/ConvoyParts';
import { ArmyLink, ConvoyIcon } from '../components/links';
import { definitions } from '../game/definitions';
import { formatDuration, minutesToMs } from '../game/format';
import { placeName, warehousesOf } from '../game/stores';
import { useAct, useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Empty, Group } from '../ui/controls';
import { Icon } from '../ui/Icon';

/** The player's convoys, the next to arrive first, and those that leave by themselves. */
export function ConvoysTab() {
  const { game, playerId } = usePlay();
  const { showConvoy, open, setDialog } = useUi();
  const convoys = game.convoys
    .filter((c) => c.ownerId === playerId)
    .sort((a, b) => Date.parse(a.arrivalAt) - Date.parse(b.arrivalAt));
  const { schedules, convoyLimit } = game;
  const used =
    schedules.length + convoys.filter((c) => c.kind === 'transfer' && !c.scheduleId).length;
  const large = warehousesOf(game.ownBuildings).filter((b) =>
    canSchedule(definitions, b.buildingType, 'from'),
  );
  const isFull = convoyLimit !== null && used >= convoyLimit;
  return (
    <>
      {convoyLimit !== null && (
        <p className={isFull ? 'warn' : 'muted'}>
          {used} of {convoyLimit} convoys in use. Every schedule counts as one; trades and plunder
          do not.
        </p>
      )}
      <Group
        title="Schedules"
        hint={`Convoys that leave again and again by themselves, between storage buildings for ${definitions.config.convoy.scheduleMinCapacity.toLocaleString()} goods or more.`}
        aside={
          large.length > 1 && (
            <button
              type="button"
              className="btn small"
              disabled={isFull}
              onClick={() => setDialog({ kind: 'schedule', id: null })}
            >
              <Icon name="plus" size={16} />
              New
            </button>
          )
        }
      >
        {schedules.length === 0 ? (
          <p className="muted">
            {large.length > 1
              ? 'None yet.'
              : 'You need two warehouses, or larger storage buildings, for one.'}
          </p>
        ) : (
          <ul className="cards">
            {schedules.map((s) => (
              <ScheduleEntry key={s.id} schedule={s} />
            ))}
          </ul>
        )}
      </Group>
      <Group title="On the road">
        {convoys.length === 0 ? (
          <Empty icon="convoy">
            None of yours is on its way.
            <button type="button" className="btn primary" onClick={() => open('stores', 'ship')}>
              Ship goods
            </button>
          </Empty>
        ) : (
          <ul className="cards">
            {convoys.map((c) => (
              <li key={c.id} className="tile-card">
                <div className="tile-head">
                  <ConvoyIcon convoy={c} size={32} />
                  <div className="line-text">
                    <strong>
                      {convoyTitle(c)} to {destinationOf(c, game)}
                    </strong>
                    <span>
                      <ConvoyLoad convoy={c} />
                    </span>
                  </div>
                  <button type="button" className="btn small" onClick={() => showConvoy(c.id)}>
                    Show
                  </button>
                </div>
                <ConvoyProgress convoy={c} />
              </li>
            ))}
          </ul>
        )}
      </Group>
    </>
  );
}

/** What came of the last time, if that was not as it should be. */
const TROUBLE: Record<ScheduleOutcome, string | null> = {
  sent: null,
  on_the_road: 'The last one is still on the road',
  nothing: 'There was nothing to send',
  no_room: 'There was no room at the other end',
  damaged: 'One of the stores is damaged',
  awaiting_escort: 'Waits for its escort',
  no_way: 'There is no way over land between the stores',
};

function ScheduleEntry({ schedule }: { schedule: ConvoySchedule }) {
  const { game } = usePlay();
  const { setDialog } = useUi();
  const now = useNow();
  const { busy, act } = useAct();
  const name = (id: string) => {
    const store = game.ownBuildings.find((b) => b.id === id);
    return store ? placeName(store) : 'a store';
  };
  const { id, goods, intervalMinutes, paused, nextDepartureAt, lastOutcome } = schedule;
  const amounts = Object.fromEntries(Object.entries(goods).map(([g, { amount }]) => [g, amount]));
  const left = nextDepartureAt ? Date.parse(nextDepartureAt) - now : 0;
  const trouble = lastOutcome && TROUBLE[lastOutcome];
  const escort = game.armies.find((a) => a.id === schedule.escortArmyId);
  return (
    <li className="tile-card">
      <div className="tile-head">
        <div className="line-text">
          <strong>
            {name(schedule.fromBuildingId)} to {name(schedule.toBuildingId)}
          </strong>
          <span>
            <AmountList amounts={amounts} /> every {formatDuration(minutesToMs(intervalMinutes))}
          </span>
          {escort && (
            <span>
              With <ArmyLink army={escort} />
            </span>
          )}
        </div>
        <button
          type="button"
          className="icon-btn small"
          disabled={busy}
          aria-label={paused ? 'Go on' : 'Pause'}
          title={paused ? 'Go on' : 'Pause'}
          onClick={() =>
            act(() =>
              game.saveSchedule(id, {
                fromBuildingId: schedule.fromBuildingId,
                toBuildingId: schedule.toBuildingId,
                goods,
                intervalMinutes,
                escortArmyId: schedule.escortArmyId,
                paused: !paused,
              }),
            )
          }
        >
          <Icon name={paused ? 'play' : 'pause'} size={16} />
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => setDialog({ kind: 'schedule', id })}
        >
          Change
        </button>
      </div>
      <span className="muted">
        {paused
          ? 'Paused'
          : left > 0
            ? `Next departure in ${formatDuration(left)}`
            : 'Leaves in a moment'}
      </span>
      {!paused && trouble && (
        <span className={lastOutcome === 'on_the_road' ? 'muted' : 'warn'}>{trouble}</span>
      )}
    </li>
  );
}
