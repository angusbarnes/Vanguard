import { isMoving, type GameClock } from '@vanguard/game-engine';
import type { Army } from '@vanguard/shared';
import { armyPosition, formatTile, legOf, tileOf } from '../game/armies';
import { armyFrame } from '../game/assets/manifest';
import type { TileCoordinate } from '../game/bridge';
import { playerColour } from '../game/colours';
import { formatDuration } from '../game/format';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { AssetIcon } from './Assets';

/** "To (20, 5), 1h 20m left", "Standing at (5, 5)", or what it does in a battle. */
export function ArmyStatus({ army, clock }: { army: Army; clock: GameClock }) {
  const now = useGameTime(clock);
  const leg = legOf(army);
  return isMoving(leg, now) ? (
    <>
      {army.battleId ? 'Retreating to' : 'To'} {formatTile(tileOf(leg.destination))},{' '}
      {formatDuration(leg.arrivalAt - now)} left
    </>
  ) : (
    <>
      {army.battleId ? 'Fighting' : army.attackingBuildingId ? 'Attacking a building' : 'Standing'}{' '}
      at {formatTile(tileOf(leg.destination))}
    </>
  );
}

/** The picture of an army on the map: its size and the colour of its owner. */
export const ArmyIcon = ({ army, size }: { army: Army; size: number }) => (
  <AssetIcon id={armyFrame(army.size)} size={size} colour={playerColour(army.ownerColour)} />
);

/** An army by name; choosing it shows it on the map. */
export function ArmyLink({
  army,
  own,
  onShowArmy,
}: {
  army: Army;
  own: boolean;
  onShowArmy: (id: string) => void;
}) {
  return (
    <button type="button" className="link amount" onClick={() => onShowArmy(army.id)}>
      <ArmyIcon army={army} size={24} />
      {army.name}
      {!own && ` (${army.ownerName})`}
    </button>
  );
}

/** The armies on a tile. They often stand on top of each other, or on a building. */
export function ArmiesHere({
  tile,
  game,
  clock,
  playerId,
  onShowArmy,
}: {
  tile: TileCoordinate;
  game: GameState;
  clock: GameClock;
  playerId: string;
  onShowArmy: (id: string) => void;
}) {
  const now = useGameTime(clock);
  const here = game.armies.filter((a) => {
    const at = tileOf(armyPosition(a, now));
    return at.x === tile.x && at.y === tile.y;
  });
  if (here.length === 0) return null;
  return (
    <section>
      <h3>Armies here</h3>
      <ul className="deposit-list">
        {here.map((army) => (
          <li key={army.id}>
            <span className="deposit-name">
              <ArmyLink army={army} own={army.ownerId === playerId} onShowArmy={onShowArmy} />
            </span>
            <span className="muted">{army.size.toLocaleString()} units</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
