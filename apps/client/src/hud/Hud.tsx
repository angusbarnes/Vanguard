import { useId, useState } from 'react';
import type { CurrentPlayer } from '@vanguard/shared';
import { updateClock } from '../api/game';
import { AssetIcon, GOODS_IDS } from '../components/Assets';
import { PlayerMark } from '../components/PlayerName';
import { allCoins, COINS, payingAccount, accountName } from '../game/bank';
import { contentsNow, totalOf } from '../game/contents';
import { assetName } from '../game/definitions';
import { formatCompact, formatDuration, formatGameDay } from '../game/format';
import { builderStatus } from '../game/projects';
import { isFull, isWarehouse } from '../game/stores';
import { useAuth } from '../state/auth';
import { useAct, useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Icon } from '../ui/Icon';

const SPEEDS = [1, 10, 60, 600, 3600];
const CONNECTION = { connecting: 'Connecting…', disconnected: 'No connection' } as const;

/** The top of the screen: what the player has, what can be collected, and the time. */
export function Hud({ player }: { player: CurrentPlayer }) {
  const { game } = usePlay();
  const { connection } = game;
  return (
    <header className="hud" data-edge="top">
      <Coins />
      <Pinned />
      <Builders />
      <span className="spacer" />
      {connection !== 'connected' && (
        <span className={`pill ${connection}`} role="status">
          {CONNECTION[connection]}
        </span>
      )}
      <CollectAll />
      <GameDay />
      <PlayerMenu player={player} />
    </header>
  );
}

/** All coins, in every account. Which of them can be spent is in the tooltip, and the accounts are behind it. */
function Coins() {
  const { game } = usePlay();
  const { open } = useUi();
  if (!game.bank) return null;
  const account = payingAccount(game.bank);
  const all = allCoins(game.bank);
  const frozen = account?.frozen ? ', which is frozen' : '';
  const pays = account
    ? `${account.balance.toLocaleString()} in the account that pays (${accountName(account)})${frozen}`
    : `${game.coins.toLocaleString()} can be spent`;
  return (
    <button
      type="button"
      className={account?.frozen ? 'hud-chip frozen' : 'hud-chip'}
      title={`${all.toLocaleString()} coins, of which ${pays}`}
      onClick={() => open('trade', 'bank')}
    >
      <AssetIcon id={COINS} />
      <span className="visually-hidden">Coins{frozen}</span>
      {formatCompact(all)}
    </button>
  );
}

/** All there is of some goods, in every store, as in the Stores section. */
function Pinned() {
  const { game } = usePlay();
  const { showItem } = useUi();
  // A fixed order, so that the bar does not reshuffle when pins change.
  const ids = GOODS_IDS.filter((id) => game.pinned.pins.includes(id));
  return (
    <div className="hud-goods" aria-label="Pinned goods" role="group">
      {ids.map((id) => {
        const all = game.holdings[id] ?? 0;
        const stored = all - (game.balances[id] ?? 0);
        const full = isFull(game.stores, id);
        return (
          <button
            key={id}
            type="button"
            className={full ? 'hud-chip full' : 'hud-chip'}
            title={`${assetName(id)}: ${all.toLocaleString()}${stored > 0 ? `, of which ${stored.toLocaleString()} in warehouses` : ''}${full ? '. The main inventory is full of it' : ''}`}
            onClick={() => showItem(id)}
          >
            <AssetIcon id={id} />
            <span className="visually-hidden">
              {full ? `${assetName(id)}, full` : assetName(id)}
            </span>
            {formatCompact(all)}
          </button>
        );
      })}
    </div>
  );
}

function Builders() {
  const { game } = usePlay();
  const { open } = useUi();
  const { builders, busy, waiting } = builderStatus(game.ownBuildings, useNow());
  return (
    <button
      type="button"
      className={busy < builders ? 'hud-chip idle' : 'hud-chip'}
      title={`${busy} of ${builders} builders at work${waiting > 0 ? `, ${waiting} projects waiting` : ''}`}
      onClick={() => open('build')}
    >
      <Icon name="build" size={16} />
      <span className="visually-hidden">Builders at work</span>
      {busy}/{builders}
      {waiting > 0 && <small>+{waiting}</small>}
    </button>
  );
}

function CollectAll() {
  const { game } = usePlay();
  const now = useNow();
  const { busy, act } = useAct();
  const waiting = game.ownBuildings
    .filter((b) => b.status === 'active' && !isWarehouse(b))
    .reduce((sum, b) => sum + totalOf(contentsNow(b, now).goods), 0);
  if (waiting === 0) return null;
  return (
    <button
      type="button"
      className="hud-chip collect"
      disabled={busy}
      title={`Send ${waiting.toLocaleString()} goods from all your buildings to their stores, or else to your main inventory`}
      onClick={() => act(() => game.collectAll())}
    >
      <Icon name="collect" size={18} />
      <span className="visually-hidden">Collect all</span>
      {formatCompact(waiting)}
    </button>
  );
}

/** Day and time of the world. */
function GameDay() {
  const { game, clock } = usePlay();
  const now = useNow();
  const start = game.timeline?.points[0]?.gameTime;
  return (
    <span className="hud-day" title="Game time">
      {start !== undefined && <time>{formatGameDay(start, now)}</time>}
      {clock.paused ? (
        <span className="tag warn">Paused</span>
      ) : (
        clock.speedMultiplier !== 1 && <span className="tag">{clock.speedMultiplier}×</span>
      )}
    </span>
  );
}

function PlayerMenu({ player }: { player: CurrentPlayer }) {
  const id = useId();
  const { logout } = useAuth();
  const { game, world } = usePlay();
  const { compact, setDialog } = useUi();
  const [leaving, setLeaving] = useState(false);
  return (
    <>
      <button type="button" className="hud-chip player" popoverTarget={id}>
        <PlayerMark colour={player.colour} />
        <span className="player-label">{player.displayName}</span>
        <Icon name="down" size={14} />
      </button>
      <div id={id} popover="auto" className="menu">
        <h2>{player.displayName}</h2>
        <p className="muted">
          {world.summary.name}
          {game.connection === 'connected' && ', connected'}
        </p>
        <GameDay />
        {player.role === 'admin' && <SpeedControls />}
        {player.role === 'admin' && !compact && (
          <button
            type="button"
            className="btn"
            popoverTarget={id}
            popoverTargetAction="hide"
            onClick={() => setDialog({ kind: 'economy' })}
          >
            <Icon name="trade" size={18} />
            Economy (administrator)
          </button>
        )}
        <button
          type="button"
          className="btn"
          disabled={leaving}
          onClick={() => {
            setLeaving(true);
            logout().catch((e: unknown) => {
              setLeaving(false);
              game.notify(e instanceof Error ? e.message : 'Could not log out.', 'error');
            });
          }}
        >
          <Icon name="logout" size={18} />
          Log out
        </button>
      </div>
    </>
  );
}

/** For administrators, until Milestone 9 gives them a place of their own. */
function SpeedControls() {
  const { clock } = usePlay();
  const { busy, act } = useAct();
  const { speedMultiplier: speed, paused } = clock;
  const speeds = SPEEDS.includes(speed) ? SPEEDS : [speed, ...SPEEDS];
  return (
    <fieldset className="speed-controls" disabled={busy}>
      <legend>Game speed (administrator)</legend>
      <button
        type="button"
        className="btn"
        onClick={() => act(() => updateClock({ paused: !paused }))}
      >
        <Icon name={paused ? 'play' : 'pause'} size={16} />
        {paused ? 'Resume' : 'Pause'}
      </button>
      <select
        aria-label="Game speed"
        value={speed}
        onChange={(e) => {
          const speedMultiplier = Number(e.target.value);
          void act(() => updateClock({ speedMultiplier }));
        }}
      >
        {speeds.map((s) => (
          <option key={s} value={s}>
            {s}× {s > 1 && `(an hour in ${formatDuration(3_600_000 / s)})`}
          </option>
        ))}
      </select>
    </fieldset>
  );
}
