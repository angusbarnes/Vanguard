import { distanceBetween, tileCentre } from '@vanguard/game-engine';
import type { AssetAmounts, Battle } from '@vanguard/shared';
import { markerOf } from '../cards/BattleCard';
import { AmountList, AssetIcon } from '../components/Assets';
import { ArmyIcon } from '../components/links';
import { formatTile, ownArmies, tileOf } from '../game/armies';
import { battleOutcome, isPresent, sideName, sideOf } from '../game/battles';
import { totalOf } from '../game/contents';
import { buildingDefinition, buildingName, definitions } from '../game/definitions';
import { formatDuration } from '../game/format';
import { armyActivity } from '../game/orders';
import { capitalsOf } from '../game/stores';
import { unitsIn } from '../game/trades';
import { useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Empty, Group } from '../ui/controls';
import { Icon } from '../ui/Icon';

/** Buildings with units in them, and those that are there to hold them. */
const quartersOf = (own: ReturnType<typeof usePlay>['game']['ownBuildings']) =>
  own
    .filter((b) => b.status === 'active')
    .map((building) => ({ building, units: unitsIn(building) }))
    .filter(
      ({ building, units }) =>
        buildingDefinition(building.buildingType)?.garrison || totalOf(units) > 0,
    )
    .sort((a, b) => totalOf(b.units) - totalOf(a.units));

/** The armies in the field, and the units that are still inside. */
export function ArmiesTab() {
  const { game } = usePlay();
  const { showArmy, showTile, startOrder, setDialog } = useUi();
  const now = useNow();
  const armies = ownArmies(game.armies);
  const quarters = quartersOf(game.ownBuildings);
  if (armies.length + quarters.length === 0) {
    return <Empty icon="army">Build a barracks to recruit and house soldiers.</Empty>;
  }
  return (
    <>
      <Group title="In the field">
        <ul className="cards">
          {armies.map(({ army, units }) => {
            const { label, tone } = armyActivity(army, now);
            const left = Date.parse(army.arrivalAt) - now;
            return (
              <li key={army.id} className="tile-card">
                <div className="tile-head">
                  <button type="button" className="line" onClick={() => showArmy(army.id)}>
                    <ArmyIcon army={army} size={32} />
                    <span className="line-text">
                      <span className="line-title">{army.name}</span>
                      <span className="line-detail">
                        <span className={`tag ${tone}`}>{label}</span> {left > 0 ? 'to' : 'at'}{' '}
                        {formatTile(tileOf(army.destination))}
                        {left > 0 && `, ${formatDuration(left)}`}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn small primary"
                    onClick={() => startOrder(army.id)}
                  >
                    <Icon name="march" size={16} />
                    {army.battleId ? 'Retreat' : 'March'}
                  </button>
                </div>
                <AmountList amounts={units} />
              </li>
            );
          })}
          {armies.length === 0 && (
            <li className="muted">None. Send units out of a garrison to form one.</li>
          )}
        </ul>
      </Group>
      {quarters.length > 0 && (
        <Group title="Inside">
          <ul className="cards">
            {quarters.map(({ building: b, units }) => {
              const n = totalOf(units);
              const garrison = buildingDefinition(b.buildingType)?.garrison;
              return (
                <li key={b.id} className="tile-card">
                  <div className="tile-head">
                    <button
                      type="button"
                      className="line"
                      onClick={() => showTile({ x: b.x, y: b.y })}
                    >
                      <AssetIcon id={b.buildingType} size={32} />
                      <span className="line-text">
                        <span className="line-title">{b.name ?? buildingName(b.buildingType)}</span>
                        <span className="line-detail">
                          {formatTile(b)}, {n > 0 ? `${n.toLocaleString()} units` : 'empty'}
                        </span>
                      </span>
                    </button>
                    {n > 0 && (
                      <button
                        type="button"
                        className="btn small"
                        onClick={() =>
                          setDialog({ kind: 'troops', from: { type: 'building', id: b.id } })
                        }
                      >
                        {garrison ? 'Send out' : 'Station'}
                      </button>
                    )}
                  </div>
                  {n > 0 && <AmountList amounts={units} />}
                </li>
              );
            })}
          </ul>
        </Group>
      )}
    </>
  );
}

/** What each kind of unit is good at, and how many the player has. */
export function UnitsTab() {
  const { game } = usePlay();
  const totals: Record<string, number> = {};
  const all: AssetAmounts[] = [
    ...ownArmies(game.armies).map((a) => a.units),
    ...quartersOf(game.ownBuildings).map((q) => q.units),
  ];
  for (const units of all) {
    for (const [id, n] of Object.entries(units)) totals[id] = (totals[id] ?? 0) + n;
  }
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>Unit</th>
          <th className="numeric">Have</th>
          <th className="numeric" title="Attack against soldiers / against armour">
            Attack
          </th>
          <th className="numeric" title="Defence">
            Def.
          </th>
          <th className="numeric">Health</th>
          <th className="numeric">Speed</th>
        </tr>
      </thead>
      <tbody>
        {[...definitions.units.values()].map((u) => (
          <tr key={u.id} title={u.description} className={totals[u.id] ? undefined : 'faint'}>
            <td>
              <span className="with-icon">
                <AssetIcon id={u.id} size={32} />
                {u.name}
              </span>
            </td>
            <td className="numeric">
              <strong>{(totals[u.id] ?? 0).toLocaleString()}</strong>
            </td>
            <td className="numeric">
              {u.attack.soft} / {u.attack.armoured}
            </td>
            <td className="numeric">{u.defence}</td>
            <td className="numeric">{u.health}</td>
            <td className="numeric">{u.mobility}</td>
          </tr>
        ))}
      </tbody>
      <caption>Attack against soldiers / against armour</caption>
    </table>
  );
}

/** Battles in progress, the player's own first, then those that are over. */
export function BattlesTab() {
  const { game, playerId } = usePlay();
  const home = capitalsOf(game.ownBuildings)[0];
  const distance = (b: Battle) => (home ? distanceBetween(tileCentre(home), b.location) : 0);
  const fighting = game.battles
    .filter((b) => !b.completedAt)
    .sort(
      (a, b) =>
        Number(!!sideOf(b, playerId)) - Number(!!sideOf(a, playerId)) || distance(a) - distance(b),
    );
  const over = game.battles.filter((b) => b.completedAt);
  if (game.battles.length === 0) {
    return <Empty icon="swords">Nobody has fought yet. Armies that meet an enemy fight.</Empty>;
  }
  return (
    <>
      {fighting.length > 0 && (
        <Group title="In progress">
          <BattleList battles={fighting} />
        </Group>
      )}
      {over.length > 0 && (
        <Group title="Over">
          <BattleList battles={over} />
        </Group>
      )}
    </>
  );
}

function BattleList({ battles }: { battles: readonly Battle[] }) {
  const { playerId } = usePlay();
  const { showBattle } = useUi();
  return (
    <ul className="lines">
      {battles.map((b) => {
        const outcome = battleOutcome(b, playerId);
        const tone = outcome === 'Won' ? 'good' : outcome === 'Lost' ? 'danger' : '';
        return (
          <li key={b.id}>
            <button type="button" className="line" onClick={() => showBattle(b.id, b.location)}>
              <AssetIcon id={markerOf(b)} size={32} />
              <span className="line-text">
                <span className="line-title">{b.name}</span>
                <span className="line-detail">
                  {sideName(b, 1, playerId)} against {sideName(b, 2, playerId)}
                </span>
              </span>
              <span className={`line-detail ${tone}`}>
                {b.completedAt
                  ? outcome
                  : `Round ${b.round}, ${b.armies.filter(isPresent).length} armies`}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
