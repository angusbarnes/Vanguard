import type { TileCoordinate } from '../game/bridge';
import {
  CONSTRUCTION_POLICY_LABEL,
  gradeDefinition,
  gradeName,
  resourceName,
  terrainDefinition,
  terrainName,
} from '../game/definitions';
import type { WorldMapData } from '../game/map/WorldMapData';
import type { GameState } from '../state/useGame';
import { ArmiesHere } from './ArmyParts';
import { AssetIcon } from './Assets';
import { BuildingDetails } from './BuildingDetails';
import { BuildMenu } from './BuildMenu';

interface TilePanelProps {
  tile: TileCoordinate;
  world: WorldMapData;
  game: GameState;
  playerId: string;
  onShowArmy: (id: string) => void;
  onClose: () => void;
}

/** Inspector for the selected tile. */
export function TilePanel({ tile, world, game, playerId, onShowArmy, onClose }: TilePanelProps) {
  const terrainId = world.terrainAt(tile.x, tile.y) ?? '';
  const terrain = terrainDefinition(terrainId);
  const deposits = world.depositsAt(tile.x, tile.y);
  const building = game.worldBuildings.find((b) => b.x === tile.x && b.y === tile.y);
  const owned = building && game.ownBuildings.find((b) => b.id === building.id);

  return (
    <aside className="inspector" aria-label="Selected tile">
      <header className="panel-header">
        <h2>
          Tile ({tile.x}, {tile.y})
        </h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>

      {game.clock && (
        <ArmiesHere
          tile={tile}
          game={game}
          clock={game.clock}
          playerId={playerId}
          onShowArmy={onShowArmy}
        />
      )}

      {building && (
        <section>
          <h3>Building</h3>
          <BuildingDetails
            building={building}
            owned={owned}
            playerId={playerId}
            game={game}
            onShowArmy={onShowArmy}
          />
        </section>
      )}

      <section>
        <h3>Terrain</h3>
        <p className="terrain-name">{terrainName(terrainId)}</p>
        {terrain && !building && (
          <p className="muted">{CONSTRUCTION_POLICY_LABEL[terrain.constructionPolicy]}</p>
        )}
      </section>

      {deposits.length > 0 && (
        <section>
          <h3>Resource deposits</h3>
          <ul className="deposit-list">
            {deposits.map((d) => (
              <li key={d.resourceId}>
                <AssetIcon id={d.resourceId} />
                <span className="deposit-name">{resourceName(d.resourceId)}</span>
                <span className={`grade grade-${d.abundanceGradeId}`}>
                  {gradeName(d.abundanceGradeId)} ×
                  {gradeDefinition(d.abundanceGradeId)?.productionMultiplier}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!building && terrain?.constructionPolicy !== 'none' && (
        <section>
          <h3>Build</h3>
          <BuildMenu tile={tile} world={world} game={game} playerId={playerId} />
        </section>
      )}
    </aside>
  );
}
