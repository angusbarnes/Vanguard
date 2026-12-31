import { useEffect, useState } from 'react';
import type {
  Battle,
  BattleArmy,
  BattleConditions,
  BattleRound,
  BattleSide,
} from '@vanguard/shared';
import { fetchBattle } from '../api/battles';
import { AmountList, AssetIcon } from '../components/Assets';
import { ArmyLink } from '../components/links';
import { formatTile, tileOf } from '../game/armies';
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
import { useAct, useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Card } from '../ui/Card';
import { Action, Group } from '../ui/controls';

const SIDES: readonly BattleSide[] = [1, 2];
const ROUNDS_SHOWN = 6;

/** Icon of a battle: crossed swords while it lasts, then a grave. */
export const markerOf = (battle: Battle) => (battle.completedAt ? 'grave' : 'battle');

/** A battle: who is winning, how it went so far, and joining it. */
export function BattleCard({ battle }: { battle: Battle }) {
  const { game, playerId } = usePlay();
  const { compact, deselect, setDialog, showBattle } = useUi();
  const { busy, act } = useAct();
  const rounds = useRounds(battle);
  const conditions = rounds.at(-1)?.conditions ?? {};
  const mine = sideOf(battle, playerId);
  const over = battle.completedAt !== null;
  const hasGrave = over && !game.isHonored(battle);
  return (
    <Card
      label="Selected battle"
      compact={compact}
      picture={<AssetIcon id={markerOf(battle)} size={32} />}
      title={battle.name}
      subtitle={
        battle.completedAt ? (
          <>
            {battleOutcome(battle, playerId)}, {formatRealTime(game.timeline, battle.completedAt)}
          </>
        ) : (
          <NextRound battle={battle} />
        )
      }
      status={<ForceBar battle={battle} />}
      onClose={deselect}
      actions={
        <>
          {!over &&
            SIDES.filter((side) => !mine || side === mine).map((side) => (
              <Action
                key={side}
                icon="swords"
                tone="danger"
                label={mine ? 'Reinforce' : `Join ${sideName(battle, side, playerId)}`}
                onClick={() =>
                  setDialog({
                    kind: 'mission',
                    mission: { type: 'join', battleId: battle.id, side },
                  })
                }
              />
            ))}
          <Action
            icon="target"
            label={`Show ${formatTile(tileOf(battle.location))}`}
            onClick={() => showBattle(battle.id, battle.location)}
          />
          {hasGrave && (
            <Action
              icon="check"
              label="Honor the fallen"
              tone="primary"
              title="Clears the grave from your map"
              disabled={busy}
              onClick={() => act(() => game.honorGrave(battle.id))}
            />
          )}
        </>
      }
    >
      {SIDES.map((side) => (
        <Side key={side} battle={battle} side={side} conditions={conditions} />
      ))}
      <Rounds battle={battle} rounds={rounds} />
    </Card>
  );
}

function NextRound({ battle }: { battle: Battle }) {
  const wait = Date.parse(battle.nextRoundAt ?? '') - useNow();
  return (
    <>
      Round {battle.round + 1} {wait > 0 ? `in ${formatDuration(wait)}` : 'is being fought…'}
    </>
  );
}

/** The two forces compared by number of units. */
function ForceBar({ battle }: { battle: Battle }) {
  const { playerId } = usePlay();
  return (
    <div className="forces">
      <div className="force-names">
        {SIDES.map((side) => (
          <span key={side}>
            {sideName(battle, side, playerId)}{' '}
            <strong className="number">{forceOf(battle, side).toLocaleString()}</strong>
          </span>
        ))}
      </div>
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
  conditions,
}: {
  battle: Battle;
  side: BattleSide;
  /** What each army fought with in the last round; for those who took part. */
  conditions: Record<string, BattleConditions>;
}) {
  const { game, playerId } = usePlay();
  return (
    <Group title={sideName(battle, side, playerId)}>
      <ul className="battle-armies">
        {armiesOf(battle, side).map((a) => {
          const army = game.armies.find((x) => x.id === a.armyId);
          const last = conditions[a.armyId];
          return (
            <li key={a.armyId}>
              <div className="between">
                {army ? (
                  <ArmyLink army={army} />
                ) : (
                  `${a.name}${a.ownerId === playerId ? '' : ` (${a.ownerName})`}`
                )}
                <span className="number">
                  {a.size.toLocaleString()} / {a.initialSize.toLocaleString()}
                  {STATUS[a.status] && ` ${STATUS[a.status]}`}
                </span>
              </div>
              {a.units && <AmountList amounts={a.units} />}
              {a.losses && Object.keys(a.losses).length > 0 && (
                <div className="loss with-icon">
                  Lost <AmountList amounts={a.losses} />
                </div>
              )}
              {last && !battle.completedAt && isPresent(a) && (
                <div className="muted">{describeConditions(last)}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Group>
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

function Rounds({ battle, rounds }: { battle: Battle; rounds: readonly BattleRound[] }) {
  const { game, playerId } = usePlay();
  const [showAll, setShowAll] = useState(false);
  if (rounds.length === 0) return null;
  const newestFirst = [...rounds].reverse();
  const shown = showAll ? newestFirst : newestFirst.slice(0, ROUNDS_SHOWN);
  return (
    <Group title="Rounds">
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
            <tr key={r.round} title={formatRealTime(game.timeline, r.at)}>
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
        <button type="button" className="btn small" onClick={() => setShowAll(true)}>
          Show all {rounds.length} rounds
        </button>
      )}
    </Group>
  );
}
