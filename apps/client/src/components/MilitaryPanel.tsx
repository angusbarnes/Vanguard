import type { GameState } from '../state/useGame';
import { ownArmies } from '../game/armies';
import { sideOf } from '../game/battles';
import { definitions } from '../game/definitions';
import { ArmyLink, ArmyStatus } from './ArmyParts';
import { BattleList } from './BattlePanel';
import { AmountList } from './Assets';
import { Panel } from './Panel';

/** The player's armies and what they are doing, and the battles in the world. */
export function MilitaryPanel({
  game,
  playerId,
  onShowArmy,
  onShowBattle,
  onClose,
}: {
  game: GameState;
  playerId: string;
  onShowArmy: (id: string) => void;
  onShowBattle: (id: string) => void;
  onClose: () => void;
}) {
  const { clock } = game;
  const own = ownArmies(game.armies);
  // Other players' finished battles only leave a grave on the map.
  const battles = game.battles.filter((b) => !b.completedAt || sideOf(b, playerId));
  return (
    <Panel title="Military" onClose={onClose}>
      {own.length === 0 ? (
        <p className="muted">
          You have no armies. Recruit soldiers at a barracks, then select it on the map to send them
          out.
        </p>
      ) : (
        <>
          <p className="muted">
            {own.length} of {definitions.config.army.maxPerPlayer} armies
          </p>
          <table className="data-table">
            <tbody>
              {own.map(({ army, units }) => (
                <tr key={army.id}>
                  <td>
                    <ArmyLink army={army} own onShowArmy={onShowArmy} />
                  </td>
                  <td>
                    <AmountList amounts={units} />
                  </td>
                  <td>{clock && <ArmyStatus army={army} clock={clock} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <h3>Battles</h3>
      {battles.length === 0 ? (
        <p className="muted">
          There is peace. Armies of different players fight when they come within{' '}
          {definitions.config.battle.engagementRadius} tiles of each other.
        </p>
      ) : (
        <BattleList battles={battles} playerId={playerId} onShowBattle={onShowBattle} />
      )}
    </Panel>
  );
}
