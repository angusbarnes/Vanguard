import { useState } from 'react';
import { isWithinRadius } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { assetName, buildingDefinition, buildingName, definitions } from '../game/definitions';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { AssetIcon } from './Assets';

/** Moves finished units from a factory to one of the player's garrisons nearby. */
export function UnitTransfer({
  building,
  units,
  game,
}: {
  building: OwnedBuilding;
  units: Readonly<Record<string, number>>;
  game: GameState;
}) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const range = definitions.config.unitTransferRange;
  const garrisons = game.ownBuildings.filter(
    (b) =>
      b.status === 'active' &&
      buildingDefinition(b.buildingType)?.garrison &&
      isWithinRadius(building, b, range),
  );
  const target = garrisons.find((b) => b.id === chosenId) ?? garrisons[0];

  if (!target) {
    return (
      <p className="muted">
        These units need a home. Build a barracks or outpost within {range} tiles to station them.
      </p>
    );
  }
  return (
    <>
      <label>
        Move to
        <select value={target.id} onChange={(e) => setChosenId(e.target.value)}>
          {garrisons.map((b) => (
            <option key={b.id} value={b.id}>
              {buildingName(b.buildingType)} ({b.x}, {b.y})
            </option>
          ))}
        </select>
      </label>
      {Object.entries(units).map(([id, held]) => (
        // Keyed by quantity, so the field returns to "all" after a move.
        <TransferRow
          key={`${id}:${held}`}
          id={id}
          held={held}
          move={(n) =>
            game.transferUnits(building.id, { toBuildingId: target.id, units: { [id]: n } })
          }
        />
      ))}
    </>
  );
}

function TransferRow({
  id,
  held,
  move,
}: {
  id: string;
  held: number;
  move: (quantity: number) => Promise<void>;
}) {
  const { busy, error, run } = useCommand();
  const [text, setText] = useState(String(held));
  const quantity = /^\d+$/.test(text) ? Number(text) : 0;
  return (
    <>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => move(quantity));
        }}
      >
        <AssetIcon id={id} />
        <span className="deposit-name">{assetName(id)}</span>
        <input
          type="number"
          min={1}
          max={held}
          value={text}
          aria-label={`Number of ${assetName(id)} to move`}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" disabled={busy || quantity < 1 || quantity > held}>
          Move
        </button>
      </form>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}
