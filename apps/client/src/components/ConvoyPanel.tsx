import { useState } from 'react';
import { plunderCapacity, type GameClock } from '@vanguard/game-engine';
import type { Convoy } from '@vanguard/shared';
import { ownArmies } from '../game/armies';
import { definitions } from '../game/definitions';
import { formatDuration } from '../game/format';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { ConvoyIcon, ConvoyLoad, ConvoyStatus, convoyTitle } from './ConvoyParts';
import { OwnedBy } from './PlayerName';

/** Inspector for the selected convoy. Those of other players can be raided. */
export function ConvoyPanel({
  convoy,
  game,
  clock,
  playerId,
  onClose,
}: {
  convoy: Convoy;
  game: GameState;
  clock: GameClock;
  playerId: string;
  onClose: () => void;
}) {
  const own = convoy.ownerId === playerId;
  const overheard = own ? undefined : game.intelligence.convoys[convoy.id];
  const safeFor = Date.parse(convoy.raidableFrom) - useGameTime(clock);
  return (
    <aside className="inspector" aria-label="Selected convoy">
      <header className="panel-header">
        <h2 className="amount">
          <ConvoyIcon convoy={convoy} size={32} />
          {convoyTitle(convoy)}
        </h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <p className="muted">
        <OwnedBy item={convoy} own={own} />
      </p>
      <p>
        <ConvoyStatus convoy={convoy} game={game} clock={clock} />
      </p>
      <p>
        Carries <ConvoyLoad convoy={overheard ? { ...convoy, goods: overheard } : convoy} />
      </p>
      {overheard && <p className="muted">Your radio tower has overheard what it carries.</p>}
      {safeFor > 0 && (
        <p className="muted">Cannot be raided for {formatDuration(safeFor)}, after the last raid</p>
      )}
      {own ? (
        <p className="muted">
          Armies of other players can raid it. An army of yours that goes with it has to be beaten
          first.
        </p>
      ) : (
        <Raid convoy={convoy} game={game} />
      )}
    </aside>
  );
}

/** Sends one of the player's armies after the convoy. */
function Raid({ convoy, game }: { convoy: Convoy; game: GameState }) {
  const [chosenId, setChosenId] = useState('');
  const { busy, error, run } = useCommand();
  const free = ownArmies(game.armies).filter(({ army }) => !army.battleId);
  const chosen = (free.find(({ army }) => army.id === chosenId) ?? free[0])?.army;
  if (!chosen) return <p className="muted">You need an army to raid it.</p>;
  const ordered = chosen.raidingConvoyId === convoy.id;
  const { speed } = definitions.config.convoy;
  const capacity = plunderCapacity({ registry: definitions }, { units: chosen.units ?? {} });
  return (
    <>
      <h3>Raid</h3>
      <label>
        With
        <select value={chosen.id} onChange={(e) => setChosenId(e.target.value)}>
          {free.map(({ army }) => (
            <option key={army.id} value={army.id}>
              {army.name} ({army.size.toLocaleString()} units)
            </option>
          ))}
        </select>
      </label>
      <div className="build-footer">
        <button
          type="button"
          disabled={busy || ordered}
          onClick={() => run(() => game.raidConvoy(chosen.id, convoy.id))}
        >
          {ordered ? 'Raid ordered' : 'Raid'}
        </button>
      </div>
      <p className="muted">
        It can carry off {capacity.toLocaleString()} goods, which then travel to your nearest store.
        Convoys go {speed} tiles an hour.
      </p>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}
