import { ownArmies } from '../game/armies';
import { buildingsNeedingAttention } from '../game/activity';
import { useNow, usePlay } from '../state/play';
import { useUi, type Section } from '../state/ui';
import { Icon, type IconName } from '../ui/Icon';

export const SECTIONS: readonly { id: Section; label: string; icon: IconName }[] = [
  { id: 'build', label: 'Build', icon: 'build' },
  { id: 'buildings', label: 'Buildings', icon: 'buildings' },
  { id: 'stores', label: 'Stores', icon: 'stores' },
  { id: 'army', label: 'Army', icon: 'army' },
  { id: 'research', label: 'Research', icon: 'research' },
  { id: 'trade', label: 'Trade', icon: 'trade' },
];

/** The sections of the game: a rail at the left, or a bar at the thumb. Numbers say what waits. */
export function Nav() {
  const { game, playerId } = usePlay();
  const { section, compact, toggle } = useUi();
  const now = useNow();
  const { research } = game;
  const waiting: Partial<Record<Section, { count: number | '!'; label: string }>> = {};
  const attention = buildingsNeedingAttention(game.ownBuildings, game.armies, research, now).length;
  if (attention > 0) waiting.buildings = { count: attention, label: 'need attention' };
  const fighting = ownArmies(game.armies).filter(({ army }) => army.battleId).length;
  if (fighting > 0) waiting.army = { count: fighting, label: 'in battle' };
  if (research && !research.project && research.universities.length > 0) {
    waiting.research = { count: '!', label: 'no project' };
  }
  const offers = game.trades.filter(
    (t) => t.status === 'open' && t.recipient?.id === playerId,
  ).length;
  if (offers > 0) waiting.trade = { count: offers, label: 'offers for you' };

  return (
    <nav className="nav" aria-label="Main menu" data-edge={compact ? 'bottom' : 'left'}>
      {SECTIONS.map(({ id, label, icon }, i) => {
        const badge = waiting[id];
        return (
          <button
            key={id}
            type="button"
            className="nav-item"
            aria-pressed={section === id}
            title={`${label} (${i + 1})`}
            onClick={() => toggle(id)}
          >
            <Icon name={icon} size={24} />
            <span className="nav-label">{label}</span>
            {badge && (
              <span className="count">
                {badge.count}
                <span className="visually-hidden"> {badge.label}</span>
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
