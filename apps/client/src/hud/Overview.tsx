import { useState, type ReactNode } from 'react';
import type { TileCoordinate } from '../game/bridge';
import { AssetIcon } from '../components/Assets';
import { convoyTitle, destinationOf } from '../components/ConvoyParts';
import { ArmyIcon, ConvoyIcon } from '../components/links';
import { activityOf, buildingsNeedingAttention } from '../game/activity';
import { ownArmies } from '../game/armies';
import { buildingName } from '../game/definitions';
import { formatDuration } from '../game/format';
import { armyActivity } from '../game/orders';
import { projectsOf } from '../game/projects';
import { useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { isLow } from '../state/useLayout';
import { Meter } from '../ui/controls';
import { Icon } from '../ui/Icon';

const CLOSED = 'vanguard.overview';
const ALERTS_SHOWN = 5;

/**
 * At the right while nothing is selected: what needs the player, where the
 * armies are, and what is under way. Every line leads to the thing itself.
 */
export function Overview() {
  const { game, playerId } = usePlay();
  const { showTile, showArmy, showConvoy, open } = useUi();
  const now = useNow();
  const [closed, setClosed] = useState(() => isLow() || localStorage.getItem(CLOSED) === 'closed');
  const toggle = () => {
    if (!isLow()) localStorage.setItem(CLOSED, closed ? 'open' : 'closed');
    setClosed(!closed);
  };

  const alerts = buildingsNeedingAttention(game.ownBuildings, game.armies, game.research, now);
  const armies = ownArmies(game.armies);
  const jobs = game.ownBuildings.filter((b) => b.status === 'active' && b.job);
  const convoys = game.convoys
    .filter((c) => c.ownerId === playerId)
    .sort((a, b) => Date.parse(a.arrivalAt) - Date.parse(b.arrivalAt));
  const projects = projectsOf(game.ownBuildings, now).sort((a, b) => a.completesAt - b.completesAt);
  const at = (b: TileCoordinate) => () => showTile({ x: b.x, y: b.y });

  return (
    <aside
      className={closed ? 'overview closed' : 'overview'}
      aria-label="Overview"
      {...(!closed && { 'data-edge': 'right' })}
    >
      <button type="button" className="overview-toggle" aria-expanded={!closed} onClick={toggle}>
        <span>Overview</span>
        {closed && alerts.length > 0 && <span className="count">{alerts.length}</span>}
        <Icon name={closed ? 'left' : 'right'} size={16} />
      </button>
      {!closed && (
        <div className="overview-body">
          {alerts.length > 0 && (
            <Lines title="Needs you">
              {alerts.slice(0, ALERTS_SHOWN).map(({ building: b, activity, attacked }) => (
                <Line
                  key={b.id}
                  picture={<AssetIcon id={b.buildingType} size={32} />}
                  title={b.name ?? buildingName(b.buildingType)}
                  detail={attacked ? 'Under attack' : activity.text}
                  tone={attacked ? 'danger' : 'warn'}
                  onClick={at(b)}
                />
              ))}
              {alerts.length > ALERTS_SHOWN && (
                <li>
                  <button type="button" className="link" onClick={() => open('buildings')}>
                    {alerts.length - ALERTS_SHOWN} more
                  </button>
                </li>
              )}
            </Lines>
          )}
          <Lines title="Armies">
            {armies.map(({ army }) => {
              const { label, tone } = armyActivity(army, now);
              const left = Date.parse(army.arrivalAt) - now;
              return (
                <Line
                  key={army.id}
                  picture={<ArmyIcon army={army} size={32} />}
                  title={army.name}
                  detail={`${label}${left > 0 ? `, ${formatDuration(left)}` : ''}`}
                  tone={tone === 'danger' ? 'danger' : tone === 'busy' ? 'info' : 'normal'}
                  onClick={() => showArmy(army.id)}
                />
              );
            })}
            {armies.length === 0 && <li className="muted">None in the field</li>}
          </Lines>
          {projects.length + jobs.length + convoys.length > 0 && (
            <Lines title="Under way">
              {projects.map(({ building: b, kind, startsAt, completesAt }) => (
                <Line
                  key={`${b.id}:${kind}`}
                  picture={<AssetIcon id={b.buildingType} size={32} />}
                  title={`${kind === 'repair' ? 'Repairs: ' : ''}${b.name ?? buildingName(b.buildingType)}`}
                  detail={
                    startsAt > now ? 'Waits for a builder' : formatDuration(completesAt - now)
                  }
                  progress={(now - startsAt) / Math.max(1, completesAt - startsAt)}
                  onClick={at(b)}
                />
              ))}
              {jobs.map((b) => {
                const { text, progress } = activityOf(b, game.research, now);
                return (
                  <Line
                    key={b.id}
                    picture={<AssetIcon id={b.buildingType} size={32} />}
                    title={b.name ?? buildingName(b.buildingType)}
                    detail={text}
                    progress={progress}
                    onClick={at(b)}
                  />
                );
              })}
              {convoys.map((c) => (
                <Line
                  key={c.id}
                  picture={<ConvoyIcon convoy={c} size={32} />}
                  title={`${convoyTitle(c)} to ${destinationOf(c, game)}`}
                  detail={
                    c.stranded ? 'No way through' : formatDuration(Date.parse(c.arrivalAt) - now)
                  }
                  progress={
                    (now - Date.parse(c.departureAt)) /
                    Math.max(1, Date.parse(c.arrivalAt) - Date.parse(c.departureAt))
                  }
                  onClick={() => showConvoy(c.id)}
                />
              ))}
            </Lines>
          )}
        </div>
      )}
    </aside>
  );
}

const Lines = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3>{title}</h3>
    <ul className="lines">{children}</ul>
  </section>
);

function Line({
  picture,
  title,
  detail,
  tone = 'normal',
  progress,
  onClick,
}: {
  picture: ReactNode;
  title: string;
  detail: string;
  tone?: 'normal' | 'info' | 'warn' | 'danger';
  progress?: number | undefined;
  onClick: () => void;
}) {
  return (
    <li>
      <button type="button" className="line" onClick={onClick}>
        {picture}
        <span className="line-text">
          <span className="line-title">{title}</span>
          <span className={`line-detail ${tone}`}>{detail}</span>
          {progress !== undefined && <Meter label={title} value={progress} tone="info" />}
        </span>
      </button>
    </li>
  );
}
