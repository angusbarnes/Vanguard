import { useEffect, useState } from 'react';
import type { GameClock, Timeline } from '@vanguard/game-engine';
import type {
  Battle,
  BattleArmy,
  BattleConditions,
  BattleRound,
  BattleSide,
} from '@vanguard/shared';
import { fetchBattle } from '../api/battles';
import { formatTile, ownArmies, tileOf } from '../game/armies';
import {
  armiesOf,
  battleOutcome,
  forceOf,
  isPresent,
  sideColour,
  sideName,
  sideOf,
} from '../game/battles';
import { cssColour } from '../game/colours';
import { formatDuration, formatRealTime } from '../game/format';
import { describeConditions } from '../game/military';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { ArmyLink } from './ArmyParts';
import { AmountList, AssetIcon } from './Assets';

const SIDES: readonly BattleSide[] = [1, 2];
const ROUNDS_SHOWN = 8;

interface BattlePanelProps {
  battle: Battle;
  game: GameState;
  clock: GameClock;
  playerId: string;
  /** Whether its grave still stands on the player's map. */
  hasGrave: boolean;
  onHonor: () => Promise<void>;
  /** Shows where it took place. */
  onShowPlace: () => void;
  onShowArmy: (id: string) => void;
  onClose: () => void;
}

/** Inspector for a battle: who is winning, how it went so far, and joining it. */
export function BattlePanel({
  battle,
  game,
  clock,
  playerId,
  hasGrave,
  onHonor,
  onShowPlace,
  onShowArmy,
  onClose,
}: BattlePanelProps) {
  const honoring = useCommand();
  const rounds = useRounds(battle);
  const conditions = rounds.at(-1)?.conditions ?? {};
  return (
    <aside className="inspector" aria-label="Selected battle">
      <header className="panel-header">
        <h2 className="amount">
          <AssetIcon id={markerOf(battle)} size={24} />
          {battle.name}
        </h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <p>
        <button type="button" className="link" onClick={onShowPlace}>
          {hasGrave ? 'Show its grave' : 'Show the place'} at {formatTile(tileOf(battle.location))}
        </button>
      </p>
      {battle.nextRoundAt && (
        <p>
          <NextRound battle={battle} clock={clock} />
        </p>
      )}
      {battle.completedAt && (
        <p>
          <strong>{battleOutcome(battle, playerId)}</strong>,{' '}
          {formatRealTime(game.timeline, battle.completedAt)}
        </p>
      )}
      {hasGrave && (
        <button
          type="button"
          className="primary honor"
          disabled={honoring.busy}
          onClick={() => honoring.run(onHonor)}
        >
          Honor the fallen
        </button>
      )}
      {honoring.error && <p className="form-error">{honoring.error}</p>}
      <ForceBar battle={battle} playerId={playerId} />
      {SIDES.map((side) => (
        <Side
          key={side}
          battle={battle}
          side={side}
          game={game}
          playerId={playerId}
          conditions={conditions}
          onShowArmy={onShowArmy}
        />
      ))}
      {!battle.completedAt && <Join battle={battle} game={game} playerId={playerId} />}
      <Rounds battle={battle} rounds={rounds} playerId={playerId} timeline={game.timeline} />
    </aside>
  );
}

function NextRound({ battle, clock }: { battle: Battle; clock: GameClock }) {
  const now = useGameTime(clock);
  const wait = Date.parse(battle.nextRoundAt ?? '') - now;
  return (
    <>
      Round {battle.round + 1} {wait > 0 ? `in ${formatDuration(wait)}` : 'is being fought…'}
    </>
  );
}

/** Icon of a battle: crossed swords while it lasts, then a grave. */
const markerOf = (battle: Battle) => (battle.completedAt ? 'grave' : 'battle');

/** The two forces compared by number of units. */
function ForceBar({ battle, playerId }: { battle: Battle; playerId: string }) {
  return (
    <div className="force-bar" aria-hidden>
      {SIDES.map((side) => (
        <span
          key={side}
          style={{
            flexGrow: forceOf(battle, side),
            background: cssColour(sideColour(battle, side, playerId)),
          }}
        />
      ))}
    </div>
  );
}

const STATUS: Record<BattleArmy['status'], string> = {
  fighting: '',
  survived: '',
  retreating: 'retreating',
  retreated: 'got away',
  destroyed: 'destroyed',
};

function Side({
  battle,
  side,
  game,
  playerId,
  conditions,
  onShowArmy,
}: Pick<BattlePanelProps, 'battle' | 'game' | 'playerId' | 'onShowArmy'> & {
  side: BattleSide;
  /** What each army fought with in the last round; for those who took part. */
  conditions: Record<string, BattleConditions>;
}) {
  return (
    <section>
      <h3>
        <span
          className="player-mark"
          style={{ background: cssColour(sideColour(battle, side, playerId)) }}
        />
        {sideName(battle, side, playerId)}: {forceOf(battle, side).toLocaleString()} left
      </h3>
      <ul className="battle-armies">
        {armiesOf(battle, side).map((a) => {
          const army = game.armies.find((x) => x.id === a.armyId);
          const own = a.ownerId === playerId;
          const last = conditions[a.armyId];
          const name = `${a.name}${own ? '' : ` (${a.ownerName})`}`;
          return (
            <li key={a.armyId}>
              <div className="battle-army">
                {army ? <ArmyLink army={army} own={own} onShowArmy={onShowArmy} /> : name}
                <span className="number">
                  {a.size.toLocaleString()} / {a.initialSize.toLocaleString()}
                </span>
              </div>
              {a.units && a.losses && (
                <div className="muted battle-army">
                  <AmountList amounts={a.units} />
                  {Object.keys(a.losses).length > 0 && (
                    <span className="amount">
                      Lost <AmountList amounts={a.losses} />
                    </span>
                  )}
                </div>
              )}
              {STATUS[a.status] && <div className="muted">{STATUS[a.status]}</div>}
              {last && !battle.completedAt && isPresent(a) && (
                <div className="muted">{describeConditions(last)}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Sends one of the player's free armies to the battle, on a side of their choice. */
function Join({ battle, game, playerId }: { battle: Battle; game: GameState; playerId: string }) {
  const [chosenId, setChosenId] = useState('');
  const { busy, error, run } = useCommand();
  const free = ownArmies(game.armies).filter(({ army }) => !army.battleId);
  const chosen = (free.find(({ army }) => army.id === chosenId) ?? free[0])?.army;
  const mine = sideOf(battle, playerId);
  if (!chosen) return null;
  return (
    <section>
      <h3>{mine ? 'Send reinforcements' : 'Join this battle'}</h3>
      <label>
        With
        <select value={chosen.id} onChange={(e) => setChosenId(e.target.value)}>
          {free.map(({ army }) => (
            <option key={army.id} value={army.id}>
              {army.name} ({army.size.toLocaleString()} units)
              {army.joiningBattleId === battle.id ? ', on its way' : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="build-footer">
        {SIDES.filter((side) => !mine || side === mine).map((side) => (
          <button
            key={side}
            type="button"
            disabled={busy}
            onClick={() => run(() => game.joinBattle(battle.id, { armyId: chosen.id, side }))}
          >
            {mine ? 'Send' : `Fight beside ${sideName(battle, side, playerId)}`}
          </button>
        ))}
      </div>
      {error && <p className="form-error">{error}</p>}
    </section>
  );
}

/** The rounds fought so far, read again after each new one. */
function useRounds({ id, round }: Battle): readonly BattleRound[] {
  const [rounds, setRounds] = useState<readonly BattleRound[]>([]);
  useEffect(() => {
    if (round === 0) return;
    let cancelled = false;
    fetchBattle(id)
      .then((r) => !cancelled && setRounds(r.rounds))
      .catch(console.warn);
    return () => {
      cancelled = true;
    };
  }, [id, round]);
  return rounds;
}

function Rounds({
  battle,
  rounds,
  playerId,
  timeline,
}: {
  battle: Battle;
  rounds: readonly BattleRound[];
  playerId: string;
  timeline: Timeline | null;
}) {
  const [showAll, setShowAll] = useState(false);
  if (rounds.length === 0) return null;
  const newestFirst = [...rounds].reverse();
  const shown = showAll ? newestFirst : newestFirst.slice(0, ROUNDS_SHOWN);
  return (
    <section>
      <h3>Rounds</h3>
      <table className="data-table">
        <thead>
          <tr>
            <th>Round</th>
            {SIDES.map((side) => (
              <th key={side} className="numeric">
                {sideName(battle, side, playerId)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.round} title={formatRealTime(timeline, r.at)}>
              <td>{r.round}</td>
              {SIDES.map((side) => (
                <td key={side} className="numeric">
                  {r.lost[side - 1] ? <span className="loss">−{r.lost[side - 1]} </span> : null}
                  {r.left[side - 1]?.toLocaleString()}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rounds.length > shown.length && (
        <button type="button" className="small" onClick={() => setShowAll(true)}>
          Show all {rounds.length} rounds
        </button>
      )}
    </section>
  );
}

/** Battles with their state; choosing one shows it on the map. */
export function BattleList({
  battles,
  playerId,
  onShowBattle,
}: {
  battles: readonly Battle[];
  playerId: string;
  onShowBattle: (id: string) => void;
}) {
  return (
    <table className="data-table">
      <tbody>
        {battles.map((b) => (
          <tr key={b.id}>
            <td>
              <button type="button" className="link amount" onClick={() => onShowBattle(b.id)}>
                <AssetIcon id={markerOf(b)} size={24} />
                {b.name}
              </button>
            </td>
            <td>
              {sideName(b, 1, playerId)} against {sideName(b, 2, playerId)}
            </td>
            <td>
              {b.completedAt
                ? battleOutcome(b, playerId)
                : `${b.armies.filter(isPresent).length} armies, round ${b.round}`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
