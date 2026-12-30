import { useState } from 'react';
import { MAX_BUILDING_NAME_LENGTH, type PublicBuilding } from '@vanguard/shared';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';

/** Names a capital, or removes its name when left empty. */
export function CapitalName({ building, game }: { building: PublicBuilding; game: GameState }) {
  const current = building.name ?? '';
  const [name, setName] = useState(current);
  const { busy, error, run } = useCommand();
  return (
    <form
      className="name-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => game.nameBuilding(building.id, name));
      }}
    >
      <label>
        Name
        <span className="name-row">
          <input
            value={name}
            maxLength={MAX_BUILDING_NAME_LENGTH}
            placeholder="Unnamed"
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="small" disabled={busy || name.trim() === current}>
            Save
          </button>
        </span>
      </label>
      {error && <p className="form-error">{error}</p>}
    </form>
  );
}
