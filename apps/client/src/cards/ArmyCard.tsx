import { useEffect, useState, type ReactNode } from 'react';
import { isMoving, plunderCapacity, SUPPLY_RESOURCES } from '@vanguard/game-engine';
import {
  MAX_ARMY_NAME_LENGTH,
  type Army,
  type ArmyStance,
  type AssetBalances,
} from '@vanguard/shared';
import { AssetIcon } from '../components/Assets';
import { ArmyIcon, ArmyLink, BuildingLink } from '../components/links';
import { destinationOf } from '../components/ConvoyParts';
import { OwnedBy } from '../components/PlayerName';
import { UnitSlots } from '../components/UnitSlots';
import { armyPosition, formatTile, legOf, speedOf, tileOf } from '../game/armies';
import { assetName, definitions } from '../game/definitions';
import { formatDuration, minutesToMs } from '../game/format';
import {
  bombardmentChoices,
  effectsNow,
  gunReach,
  outOfFuel,
  SEARCH_BEYOND_REACH,
} from '../game/military';
import { armyActivity } from '../game/orders';
import { useAct, useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import type { GameState } from '../state/useGame';
import { Card } from '../ui/Card';
import { Action, EditableName, Group, Meter, Segmented, Switch } from '../ui/controls';

/** The selected army: orders for its owner, the public view for others. */
export function ArmyCard({ army }: { army: Army }) {
  const { game, playerId } = usePlay();
  const { compact, deselect, setDialog, showBattle } = useUi();
  const now = useNow();
  const { act } = useAct();
  const own = army.ownerId === playerId;
  const overheard = own ? undefined : game.intelligence.armies[army.id];
  const { battleId } = army;
  const truce = Date.parse(army.engageableFrom) - now;
  return (
    <Card
      label="Selected army"
      compact={compact}
      picture={<ArmyIcon army={army} size={32} />}
      title={
        own ? (
          <EditableName
            name={army.name}
            value={army.name}
            maxLength={MAX_ARMY_NAME_LENGTH}
            placeholder="Empty for a random name"
            onSave={(name) => act(() => game.nameArmy(army.id, name))}
          />
        ) : (
          army.name
        )
      }
      subtitle={
        <>
          <OwnedBy item={army} own={own} /> · {army.size.toLocaleString()}{' '}
          {army.size === 1 ? 'unit' : 'units'}
        </>
      }
      status={<Status army={army} />}
      onClose={deselect}
      actions={
        army.units ? (
          <Orders army={army} units={army.units} />
        ) : (
          <>
            {battleId ? (
              <Action icon="swords" label="Battle" onClick={() => showBattle(battleId)} />
            ) : (
              <Action
                icon="target"
                label="Pursue"
                tone="danger"
                onClick={() =>
                  setDialog({ kind: 'mission', mission: { type: 'pursue', armyId: army.id } })
                }
              />
            )}
          </>
        )
      }
    >
      {army.units ? (
        <OwnArmy army={army} units={army.units} />
      ) : overheard ? (
        <Group title="As your radio tower hears it">
          <UnitSlots units={overheard} />
        </Group>
      ) : (
        <p className="muted">
          What it is made of is only known if one of your radio towers overhears it.
        </p>
      )}
      {!battleId && truce > 0 && (
        <p className="muted">Cannot be drawn into a battle for {formatDuration(truce)}.</p>
      )}
    </Card>
  );
}

/** What it is doing, where, and for how long. */
function Status({ army }: { army: Army }) {
  const { game } = usePlay();
  const now = useNow();
  const { label, tone } = armyActivity(army, now);
  const leg = legOf(army);
  const moving = isMoving(leg, now);
  const place = formatTile(tileOf(leg.destination));
  return (
    <>
      <div className="status-line">
        <span className={`tag ${tone}`}>{label}</span>
        <span>
          {moving ? 'to' : 'at'} {place}
        </span>
        {moving && <span className="number">{formatDuration(leg.arrivalAt - now)}</span>}
      </div>
      {moving && (
        <Meter
          label="Journey"
          tone="info"
          value={(now - leg.departureAt) / Math.max(1, leg.arrivalAt - leg.departureAt)}
        />
      )}
      <Purpose army={army} game={game} />
    </>
  );
}

/** What it was sent for, if that is more than going somewhere. */
function Purpose({ army, game }: { army: Army; game: GameState }): ReactNode {
  const { showConvoy } = useUi();
  const target = game.armies.find((a) => a.id === army.pursuingArmyId);
  if (target) {
    return (
      <p>
        After <ArmyLink army={target} />
      </p>
    );
  }
  const building = game.worldBuildings.find((b) => b.id === army.target?.buildingId);
  if (building && army.target) {
    return (
      <p>
        {army.target.order === 'station' ? 'To enter' : 'To destroy'}{' '}
        <BuildingLink building={building} />
      </p>
    );
  }
  const convoy = game.convoys.find((c) => c.id === army.escortingConvoyId);
  if (convoy) {
    return (
      <p>
        With the{' '}
        <button type="button" className="link" onClick={() => showConvoy(convoy.id)}>
          convoy
        </button>{' '}
        to {destinationOf(convoy, game)}
      </p>
    );
  }
  if (game.schedules.some((s) => s.escortArmyId === army.id)) {
    return (
      <p className="muted">
        Escorts a convoy schedule. When it has nothing else to do, it goes back to where the convoys
        leave.
      </p>
    );
  }
  if (army.safeConductFrom) {
    return (
      <p>
        Delivers a trade. {nameOfPlayer(game, army.safeConductFrom)} leaves it alone until it
        arrives, or until you give it another order.
      </p>
    );
  }
  return null;
}

/** The other party of a trade, as far as the trades list names them. */
const nameOfPlayer = (game: GameState, id: string): string =>
  game.trades.flatMap((t) => [t.seller, t.recipient]).find((p) => p?.id === id)?.name ??
  'The other player';

function Orders({ army, units }: { army: Army; units: AssetBalances }) {
  const { game } = usePlay();
  const { startOrder, setDialog, showBattle } = useUi();
  const now = useNow();
  const { busy, act } = useAct();
  const moving = isMoving(legOf(army), now);
  const { battleId } = army;
  const why = battleId
    ? 'Not during a battle'
    : moving
      ? 'An army has to stand still to be split, merged or stationed'
      : undefined;
  return (
    <>
      <Action
        icon="march"
        label={battleId ? 'Retreat' : 'March'}
        tone="primary"
        title="Choose where it goes, or what it attacks (M)"
        onClick={() => startOrder(army.id)}
      />
      {(moving || army.target || army.bombarding || army.escortingConvoyId) && (
        <Action
          icon="stop"
          label={battleId ? 'Turn back' : 'Stop'}
          disabled={busy}
          onClick={() => act(() => game.stopArmy(army.id))}
        />
      )}
      {battleId ? (
        <Action icon="swords" label="Battle" onClick={() => showBattle(battleId)} />
      ) : (
        <Action
          icon="troops"
          label="Split / Merge"
          disabled={why !== undefined}
          title={why ?? 'Split, merge or station'}
          onClick={() => setDialog({ kind: 'troops', from: { type: 'army', id: army.id } })}
        />
      )}
      <Fire army={army} units={units} />
    </>
  );
}

/** Opens the list of what its guns could fire at. */
function Fire({ army, units }: { army: Army; units: AssetBalances }) {
  const { game, world } = usePlay();
  const now = useNow();
  const { busy, act } = useAct();
  const [open, setOpen] = useState(false);
  const reach = gunReach(units, effectsNow(game.research, now));
  const from = tileOf(armyPosition(army, now));
  // Its targets may be off the screen.
  const range = open && reach !== null ? Math.ceil(reach + SEARCH_BEYOND_REACH) : null;
  useEffect(
    () => (range === null ? undefined : world.pin(from.x, from.y, range)),
    [world, from.x, from.y, range],
  );
  if (reach === null || army.battleId) return null;
  const choices = open ? bombardmentChoices(army, reach, now, game) : [];
  return (
    <>
      <Action
        icon="bomb"
        label="Bombard"
        tone="danger"
        pressed={open}
        title={`Fire at something within ${reach} tiles`}
        onClick={() => setOpen((o) => !o)}
      />
      {open && (
        <ul className="lines fire-list">
          {choices.map((c) => (
            <li key={c.key}>
              <button
                type="button"
                className="line"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  void act(() => game.bombardArmy(army.id, c.target));
                }}
              >
                <span className="line-text">
                  <span className="line-title">{c.label}</span>
                  <span className={`line-detail ${c.distance <= reach ? 'good' : ''}`}>
                    {c.distance.toFixed(1)} tiles,{' '}
                    {c.distance <= reach ? 'in range' : 'it marches closer first'}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {choices.length === 0 && <li className="muted">There is nothing to fire at nearby.</li>}
        </ul>
      )}
    </>
  );
}

const STANCES: { id: ArmyStance; label: string }[] = [
  { id: 'assault', label: 'Assault' },
  { id: 'standard', label: 'Standard' },
  { id: 'hold', label: 'Hold' },
];

function stanceEffect(stance: ArmyStance): string {
  const { assault, hold } = definitions.config.battle.stances;
  switch (stance) {
    case 'assault':
      return `Deals ${assault.dealtPercent}% more, takes ${assault.takenPercent}% more. Dug-in enemies are only half as protected from it.`;
    case 'hold':
      return `Deals ${-hold.dealtPercent}% less, takes ${-hold.takenPercent}% less. Retreating costs ${hold.retreatLossFactor} times as many.`;
    default:
      return 'Neither bolder nor more careful than usual.';
  }
}

function OwnArmy({ army, units }: { army: Army; units: AssetBalances }) {
  const { game } = usePlay();
  const now = useNow();
  const { busy, act } = useAct();
  const speed = speedOf(units, game.research, now, outOfFuel(units, army));
  const { battle, supply, convoy } = definitions.config;
  const wounded = Object.keys(army.wounds ?? {});
  const dugInAt = army.dugInAt && !isMoving(legOf(army), now) ? Date.parse(army.dugInAt) : null;
  const { supplies } = army;
  const carried = SUPPLY_RESOURCES.filter(
    (r) => supplies && (supplies.capacity[r] > 0 || supplies.carried[r] > 0),
  );
  const stance = army.stance ?? 'standard';
  const capacity = plunderCapacity({ registry: definitions }, { units });
  return (
    <>
      {army.battleId && (
        <p className="muted">
          To retreat, send it more than {battle.engagementRadius} tiles away. It takes fire on the
          way out without returning it, and leaves {battle.retreatLossPercent}% behind.
        </p>
      )}
      <Group
        title="Units"
        aside={<span className="number">{speed.toFixed(1)} tiles/h</span>}
        hint={`An army is as fast as its slowest unit. Wounds heal within ${formatDuration(minutesToMs(battle.woundHealMinutes))}.`}
      >
        <UnitSlots units={units} wounded={wounded} />
        {dugInAt !== null && (
          <p className={dugInAt <= now ? 'gain' : 'muted'}>
            {dugInAt <= now
              ? `Dug in: takes ${battle.dugIn.takenPercent}% less damage`
              : `Digging in, ready in ${formatDuration(dugInAt - now)}`}
          </p>
        )}
      </Group>
      {supplies && carried.length > 0 && (
        <Group
          title="Supplies"
          hint={`Loaded beside your garrisons, around your capital and beside warehouses that supply. Without ammunition units deal ${supply.withoutAmmunition * 100}%, vehicles without fuel are slow, and guns without shells stay silent.`}
        >
          <ul className="meters">
            {carried.map((r) => {
              const share = supplies.carried[r] / Math.max(1, supplies.capacity[r]);
              return (
                <li key={r}>
                  <AssetIcon id={r} />
                  <span className="meter-label">{assetName(r)}</span>
                  <Meter
                    label={assetName(r)}
                    value={share}
                    tone={share < 0.25 ? 'danger' : share < 0.6 ? 'warn' : 'good'}
                  />
                  <span className="number">
                    {supplies.carried[r]}/{supplies.capacity[r]}
                  </span>
                </li>
              );
            })}
          </ul>
        </Group>
      )}
      <Group title="Stance">
        <Segmented
          label="Stance"
          value={stance}
          disabled={busy}
          options={STANCES.map((s) => ({ ...s, title: stanceEffect(s.id) }))}
          onChange={(next) => act(() => game.setArmyStance(army.id, next))}
        />
        <p className="muted">{stanceEffect(stance)}</p>
      </Group>
      <Switch
        label="Raid passing convoys"
        detail={`Within ${convoy.raidRange} ${convoy.raidRange === 1 ? 'tile' : 'tiles'}, up to ${capacity.toLocaleString()} goods from each`}
        checked={army.raiding ?? false}
        disabled={busy}
        onChange={(raiding) => act(() => game.setRaiding(army.id, raiding))}
      />
    </>
  );
}
