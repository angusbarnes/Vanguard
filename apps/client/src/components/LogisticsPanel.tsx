import type { TileCoordinate } from '../game/bridge';
import { definitions } from '../game/definitions';
import { goodsIn, warehousesOf } from '../game/stores';
import type { GameState } from '../state/useGame';
import { AmountList } from './Assets';
import { BuildingLink } from './BuildingLink';
import { ConvoyIcon, ConvoyLoad, ConvoyStatus, convoyTitle } from './ConvoyParts';
import { Panel } from './Panel';

/** The player's warehouses with what is in them, and their convoys. */
export function LogisticsPanel({
  game,
  playerId,
  onShowTile,
  onShowConvoy,
  onClose,
}: {
  game: GameState;
  playerId: string;
  onShowTile: (tile: TileCoordinate) => void;
  onShowConvoy: (id: string) => void;
  onClose: () => void;
}) {
  const { clock } = game;
  const warehouses = warehousesOf(game.ownBuildings);
  const convoys = game.convoys
    .filter((c) => c.ownerId === playerId)
    .sort((a, b) => Date.parse(a.arrivalAt) - Date.parse(b.arrivalAt));
  return (
    <Panel title="Logistics" onClose={onClose}>
      <h3>Warehouses</h3>
      {warehouses.length === 0 && (
        <p className="muted">
          You have no warehouse yet. It stores goods away from your capital, collects from the
          buildings around it and supplies them.
        </p>
      )}
      {warehouses.map((b) => {
        const does = [b.autoCollect && 'collects', b.autoSupply && 'supplies'].filter(Boolean);
        const goods = goodsIn(b);
        return (
          <div key={b.id} className="build-option trade-card">
            <div className="build-heading">
              <BuildingLink building={b} onShowTile={onShowTile} />
              <span className="muted">Room for {(b.freeSpace ?? 0).toLocaleString()}</span>
            </div>
            {Object.keys(goods).length > 0 ? (
              <AmountList amounts={goods} />
            ) : (
              <p className="muted">Empty</p>
            )}
            <p className="muted">
              {does.length > 0 ? `It ${does.join(' and ')}.` : 'It only stores.'}
            </p>
          </div>
        );
      })}
      <h3>Convoys</h3>
      {convoys.length === 0 && (
        <p className="muted">
          None of yours is on its way. Select a warehouse or capital to send one, up to{' '}
          {definitions.config.convoy.maxPerPlayer} at a time.
        </p>
      )}
      {clock &&
        convoys.map((c) => (
          <div key={c.id} className="build-option trade-card">
            <button type="button" className="link amount" onClick={() => onShowConvoy(c.id)}>
              <ConvoyIcon convoy={c} size={24} />
              {convoyTitle(c)}
            </button>
            <div>
              <ConvoyLoad convoy={c} />
            </div>
            <p className="muted">
              <ConvoyStatus convoy={c} game={game} clock={clock} />
            </p>
          </div>
        ))}
    </Panel>
  );
}
