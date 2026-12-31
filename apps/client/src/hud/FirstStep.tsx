import { AssetIcon } from '../components/Assets';
import { definitions } from '../game/definitions';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';

/** For a player without any building: what to begin with. */
export function FirstStep() {
  const { game } = usePlay();
  const { startPlacing } = useUi();
  const capital = [...definitions.buildings.values()].find(
    (d) => d.effects && game.freeConstructions.includes(d.id),
  );
  if (!capital || game.ownBuildings.length > 0) return null;
  return (
    <section className="mode-banner first-step" aria-label="First step">
      <AssetIcon id={capital.id} size={32} />
      <div className="mode-text">
        <strong>Found your {capital.name.toLowerCase()}</strong>
        <span className="muted">
          Your first is free. Look for a place with minerals, forest and room around it.
        </span>
      </div>
      <div className="mode-actions">
        <button type="button" className="btn primary" onClick={() => startPlacing(capital.id)}>
          Choose a place
        </button>
      </div>
    </section>
  );
}
