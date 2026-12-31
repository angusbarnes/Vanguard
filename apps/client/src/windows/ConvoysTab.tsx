import { ConvoyLoad, ConvoyProgress, convoyTitle, destinationOf } from '../components/ConvoyParts';
import { ConvoyIcon } from '../components/links';
import { definitions } from '../game/definitions';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Empty } from '../ui/controls';

/** The player's convoys, the next to arrive first. */
export function ConvoysTab() {
  const { game, playerId } = usePlay();
  const { showConvoy, open } = useUi();
  const convoys = game.convoys
    .filter((c) => c.ownerId === playerId)
    .sort((a, b) => Date.parse(a.arrivalAt) - Date.parse(b.arrivalAt));
  if (convoys.length === 0) {
    return (
      <Empty icon="convoy">
        None of yours is on its way. You can have {definitions.config.convoy.maxPerPlayer} at a
        time.
        <button type="button" className="btn primary" onClick={() => open('stores', 'ship')}>
          Ship goods
        </button>
      </Empty>
    );
  }
  return (
    <ul className="cards">
      {convoys.map((c) => (
        <li key={c.id} className="tile-card">
          <div className="tile-head">
            <ConvoyIcon convoy={c} size={32} />
            <div className="line-text">
              <strong>
                {convoyTitle(c)} to {destinationOf(c, game)}
              </strong>
              <span>
                <ConvoyLoad convoy={c} />
              </span>
            </div>
            <button type="button" className="btn small" onClick={() => showConvoy(c.id)}>
              Show
            </button>
          </div>
          <ConvoyProgress convoy={c} />
        </li>
      ))}
    </ul>
  );
}
