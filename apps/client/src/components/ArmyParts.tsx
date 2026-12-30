import { isMoving, type GameClock } from '@vanguard/game-engine';
import type { Army } from '@vanguard/shared';
import { armyName, armyPosition, formatTile, legOf, tileOf } from '../game/armies';
import type { TileCoordinate } from '../game/bridge';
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
      <AssetIcon id={own ? 'army_own' : 'army_rival'} size={24} />
      {armyName(army)}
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
