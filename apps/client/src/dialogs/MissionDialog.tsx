import { useState } from 'react';
import { plunderCapacity, tileCentre, type MapPoint } from '@vanguard/game-engine';
import type { Army, AssetBalances } from '@vanguard/shared';
import { ArmyIcon } from '../components/links';
import { armyPosition, ownArmies } from '../game/armies';
import { sideName } from '../game/battles';
import { definitions } from '../game/definitions';
import { formatDuration } from '../game/format';
import {
  armyActivity,
  describeBuilding,
  giveOrder,
  goalOf,
  journeyTo,
  siegeDuration,
  type ArmyOrder,
} from '../game/orders';
import { useArmyRoutes } from '../state/useArmyRoutes';
import { useNow, usePlay, type Play } from '../state/play';
import { useUi, type Mission } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Empty, Failure } from '../ui/controls';
import { Dialog } from '../ui/Window';

interface Plan {
  title: string;
  verb: string;
  order: ArmyOrder;
  to: MapPoint;
  /** How close is close enough, in tiles. */
  stopShort: number;
  note: string;
}

/** The mission in terms of what is on the map now, or null if it is gone. */
function planOf({ game, playerId }: Play, mission: Mission, now: number): Plan | null {
  const { siege, battle, convoy: convoys } = definitions.config;
  switch (mission.type) {
    case 'attack': {
      const building = game.worldBuildings.find((b) => b.id === mission.buildingId);
      return building
        ? {
            title: `Attack ${describeBuilding(building, playerId)}`,
            verb: 'Attack',
            order: { type: 'attack', building },
            to: tileCentre(building),
            stopShort: siege.range,
            note: `Whoever destroys it takes ${siege.lootPercent}% of the goods and equipment inside.`,
          }
        : null;
    }
    case 'pursue': {
      const army = game.armies.find((a) => a.id === mission.armyId);
      return army
        ? {
            title: `Pursue ${army.name}`,
            verb: 'Pursue',
            order: { type: 'pursue', army },
            to: armyPosition(army, now),
            stopShort: 0,
            note: `Your army follows it wherever it goes. They fight within ${battle.engagementRadius} tiles of each other.`,
          }
        : null;
    }
    case 'escort': {
      const convoy = game.convoys.find((c) => c.id === mission.convoyId);
      return convoy
        ? {
            title: 'Escort your convoy',
            verb: 'Escort',
            order: { type: 'escort', convoy },
            to: armyPosition(convoy, now),
            stopShort: 0,
            note: 'They travel together from where they meet, as fast as the slower of the two. Whoever wants the goods has to beat the army first.',
          }
        : null;
    }
    case 'raid': {
      const convoy = game.convoys.find((c) => c.id === mission.convoyId);
      return convoy
        ? {
            title: `Raid ${convoy.ownerName}'s convoy`,
            verb: 'Raid',
            order: { type: 'raid', convoy },
            to: armyPosition(convoy, now),
            stopShort: 0,
            note: `Convoys go ${convoys.speed} tiles an hour. What your army carries off travels to your nearest store.`,
          }
        : null;
    }
    case 'join': {
      const fight = game.battles.find((b) => b.id === mission.battleId && !b.completedAt);
      return fight
        ? {
            title: `Fight beside ${sideName(fight, mission.side, playerId)}`,
            verb: 'Send',
            order: { type: 'join', battle: fight, side: mission.side },
            to: fight.location,
            stopShort: 0,
            note: 'It joins the fight when it arrives.',
          }
        : null;
    }
  }
}

/** Which army to send, with how long each would take and what it could do. */
export function MissionDialog({ mission }: { mission: Mission }) {
  const play = usePlay();
  const { game } = play;
  const { setDialog } = useUi();
  const now = useNow();
  const { busy, error, run } = useCommand();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const close = () => setDialog(null);
  const plan = planOf(play, mission, now);
  const ways = useArmyRoutes(plan ? goalOf(plan.to, plan.order, now) : null);
  if (!plan) {
    return (
      <Dialog title="Send an army" onClose={close}>
        <p>That is no longer there.</p>
      </Dialog>
    );
  }

  const outcome = (army: Army, units: AssetBalances): { text: string; able: boolean } => {
    if (plan.order.type === 'attack') {
      const siege = siegeDuration(units, plan.order.building);
      return siege === null
        ? { text: 'Too weak to damage it', able: false }
        : { text: `Destroys it in ${formatDuration(siege)}`, able: true };
    }
    if (plan.order.type === 'raid') {
      const capacity = plunderCapacity({ registry: definitions }, { units });
      return { text: `Carries off ${capacity.toLocaleString()} goods`, able: true };
    }
    return { text: armyActivity(army, now).label, able: true };
  };
  const armies = ownArmies(game.armies)
    .filter(({ army }) => !army.battleId)
    .map(({ army, units }) => ({
      army,
      ...outcome(army, units),
      ...journeyTo(army, units, plan.to, now, game.research, plan.stopShort, ways.get(army.id)),
      blocked: ways.get(army.id)?.reaches === false,
    }))
    .sort(
      (a, b) =>
        Number(b.able) - Number(a.able) || (a.duration ?? Infinity) - (b.duration ?? Infinity),
    );
  const chosen = armies.find(({ army }) => army.id === chosenId) ?? armies[0];

  return (
    <Dialog
      title={plan.title}
      hint={plan.note}
      onClose={close}
      footer={
        chosen && (
          <>
            <div className="dialog-summary">
              <Failure message={error} />
            </div>
            <button
              type="button"
              className={plan.order.type === 'escort' ? 'btn primary' : 'btn danger'}
              disabled={busy || !chosen.able}
              onClick={() =>
                run(async () => {
                  await giveOrder(game, chosen.army.id, plan.to, plan.order);
                  game.notify(`${chosen.army.name} is on its way.`);
                  close();
                })
              }
            >
              {plan.verb} with {chosen.army.name}
            </button>
          </>
        )
      }
    >
      {armies.length === 0 ? (
        <Empty icon="army">
          You have no army that is free. Send units out of a garrison to form one.
        </Empty>
      ) : (
        <ul className="choices" role="radiogroup" aria-label="Army">
          {armies.map(({ army, text, able, duration, blocked }) => (
            <li key={army.id}>
              <label className={able ? 'choice' : 'choice unable'}>
                <input
                  type="radio"
                  name="army"
                  checked={army.id === chosen?.army.id}
                  onChange={() => setChosenId(army.id)}
                />
                <ArmyIcon army={army} size={32} />
                <span className="line-text">
                  <span className="line-title">{army.name}</span>
                  <span className="muted">
                    {army.size.toLocaleString()} units. {text}
                    {blocked && <span className="warn">. No way over land</span>}
                  </span>
                </span>
                <span className="number">
                  {duration === null ? '–' : duration === 0 ? 'There' : formatDuration(duration)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
