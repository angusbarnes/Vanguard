import { useState } from 'react';
import { isMoving, plunderCapacity, SUPPLY_RESOURCES } from '@vanguard/game-engine';
import type { Army, ArmyStance, AssetBalances } from '@vanguard/shared';
import { legOf } from '../game/armies';
import { assetName, definitions } from '../game/definitions';
import { formatDuration } from '../game/format';
import { bombardmentChoices, effectsNow, gunReach } from '../game/military';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { AssetIcon } from './Assets';

/** How an army fights: its stance, what it carries, its condition and its guns. */

interface Props {
  army: Army;
  units: AssetBalances;
  game: GameState;
  now: number;
}

const STANCES: { stance: ArmyStance; label: string }[] = [
  { stance: 'standard', label: 'Standard' },
  { stance: 'assault', label: 'Assault' },
  { stance: 'hold', label: 'Hold' },
];

function stanceEffect(stance: ArmyStance): string {
  const { assault, hold } = definitions.config.battle.stances;
  switch (stance) {
    case 'assault':
      return `Deals ${assault.dealtPercent}% more and takes ${assault.takenPercent}% more. Dug-in enemies are only half as protected from it.`;
    case 'hold':
      return `Deals ${-hold.dealtPercent}% less and takes ${-hold.takenPercent}% less. Retreating costs ${hold.retreatLossFactor} times as many.`;
    default:
      return 'Neither bolder nor more careful than usual.';
  }
}

export function Stance({ army, game }: Pick<Props, 'army' | 'game'>) {
  const { busy, error, run } = useCommand();
  const current = army.stance ?? 'standard';
  return (
    <>
      <h3>Stance</h3>
      <div className="build-footer" role="group" aria-label="Stance">
        {STANCES.map(({ stance, label }) => (
          <button
            key={stance}
            type="button"
            aria-pressed={stance === current}
            disabled={busy}
            title={stanceEffect(stance)}
            onClick={() => run(() => game.setArmyStance(army.id, stance))}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="muted">{stanceEffect(current)}</p>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

/** Whether it raids convoys that pass by. */
export function Raiding({ army, game }: Pick<Props, 'army' | 'game'>) {
  const { busy, error, run } = useCommand();
  const { raidRange } = definitions.config.convoy;
  const capacity = plunderCapacity({ registry: definitions }, { units: army.units ?? {} });
  return (
    <>
      <label className="check-line">
        <input
          type="checkbox"
          checked={army.raiding ?? false}
          disabled={busy}
          onChange={(e) => {
            const { checked } = e.target;
            void run(() => game.setRaiding(army.id, checked));
          }}
        />
        Raid convoys that come within {raidRange} {raidRange === 1 ? 'tile' : 'tiles'}
      </label>
      {army.raiding && (
        <p className="muted">
          It takes up to {capacity.toLocaleString()} goods from each, and sends them to your nearest
          store.
        </p>
      )}
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

/** Digging in, wounds and supplies. */
export function Condition({ army, now }: Pick<Props, 'army' | 'now'>) {
  const moving = isMoving(legOf(army), now);
  const dugInAt = army.dugInAt ? Date.parse(army.dugInAt) : null;
  const wounded = Object.keys(army.wounds ?? {});
  const { supplies } = army;
  const carried = SUPPLY_RESOURCES.filter(
    (r) => supplies && (supplies.capacity[r] > 0 || supplies.carried[r] > 0),
  );
  const { dugIn, woundHealMinutes } = definitions.config.battle;
  const { withoutAmmunition } = definitions.config.supply;
  return (
    <>
      {!moving && dugInAt !== null && (
        <p title={`Dug-in units take ${dugIn.takenPercent}% less damage.`}>
          {dugInAt <= now ? 'Dug in' : `Digging in, ready in ${formatDuration(dugInAt - now)}`}
        </p>
      )}
      {wounded.length > 0 && (
        <p className="muted">
          Some {wounded.map((id) => assetName(id).toLowerCase()).join(', ')} are wounded. Wounds
          heal within {formatDuration(woundHealMinutes * 60_000)}.
        </p>
      )}
      {supplies && carried.length > 0 && (
        <>
          <h3>Supplies</h3>
          <ul className="deposit-list">
            {carried.map((r) => (
              <li key={r}>
                <AssetIcon id={r} />
                <span className="deposit-name">{assetName(r)}</span>
                <span className={supplies.carried[r] === 0 ? 'loss' : 'muted'}>
                  {supplies.carried[r]} / {supplies.capacity[r]}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted">
            Loaded beside your garrisons and around your capital, from your inventory, and beside
            warehouses that supply. Without ammunition units deal {withoutAmmunition * 100}%,
            vehicles without fuel are slow, and guns without shells stay silent.
          </p>
        </>
      )}
    </>
  );
}

/** Sends the artillery of an army against something far away. */
export function Bombard({ army, units, game, now }: Props) {
  const { busy, error, run } = useCommand();
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const reach = gunReach(units, effectsNow(game.research, now));
  if (reach === null || army.battleId) return null;
  const choices = bombardmentChoices(army, reach, now, game);
  const chosen = choices.find((c) => c.key === chosenKey) ?? choices[0];
  const active = army.bombarding;
  const activeLabel =
    active &&
    (choices.find((c) => c.target.kind === active.kind && c.target.id === active.id)?.label ??
      'a target');
  return (
    <>
      <h3>Bombard</h3>
      <p className="muted">Range {reach} tiles. Stop ends a bombardment.</p>
      {activeLabel && <p>Bombarding {activeLabel}</p>}
      {chosen ? (
        <>
          <label>
            Target
            <select value={chosen.key} onChange={(e) => setChosenKey(e.target.value)}>
              {choices.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}, {c.distance.toFixed(1)} tiles
                </option>
              ))}
            </select>
          </label>
          <div className="build-footer">
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => game.bombardArmy(army.id, chosen.target))}
            >
              {chosen.distance <= reach ? 'Open fire' : 'March to range and open fire'}
            </button>
          </div>
        </>
      ) : (
        <p className="muted">There is nothing to fire at nearby.</p>
      )}
      {error && <p className="form-error">{error}</p>}
    </>
  );
}
