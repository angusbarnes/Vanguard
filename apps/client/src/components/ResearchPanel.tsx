import { missingPrerequisites, researchPointsAt, type GameClock } from '@vanguard/game-engine';
import type { ResearchDefinition, ResearchResponse } from '@vanguard/shared';
import { assetName, definitions, researchName } from '../game/definitions';
import { formatDuration } from '../game/format';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { AmountList } from './Assets';
import { Panel } from './Panel';

/** Current project, and everything there is to discover. */
export function ResearchPanel({ game, onClose }: { game: GameState; onClose: () => void }) {
  const { research, clock } = game;
  return (
    <Panel title="Research" onClose={onClose}>
      {!research || !clock ? (
        <p className="muted">Loading…</p>
      ) : (
        <ResearchContent research={research} clock={clock} game={game} />
      )}
    </Panel>
  );
}

function ResearchContent({
  research,
  clock,
  game,
}: {
  research: ResearchResponse;
  clock: GameClock;
  game: GameState;
}) {
  const now = useGameTime(clock);
  const universities = research.universities.map((u) => ({
    ...u,
    activeFrom: Date.parse(u.activeFrom),
  }));
  const active = universities.filter((u) => u.activeFrom <= now);
  const pointsPerHour = active.reduce((sum, u) => sum + u.pointsPerHour, 0);
  const completed = new Set(research.completed.map((c) => c.researchId));
  const { project } = research;
  const current = project && definitions.research.get(project.researchId);
  const damaged = game.ownBuildings.some(
    (b) => b.damagedAt && definitions.buildings.get(b.buildingType)?.research,
  );

  return (
    <>
      {active.length === 0 ? (
        <p className="muted">
          {universities.length > 0
            ? 'Your first university is still under construction.'
            : damaged
              ? 'Your university is damaged. Repair it to continue.'
              : 'Build a university to start researching.'}
        </p>
      ) : (
        <p>
          {active.length} {active.length === 1 ? 'university' : 'universities'}, {pointsPerHour}{' '}
          points per hour
        </p>
      )}
      {project && (
        <section>
          <h3>In progress</h3>
          <p className="terrain-name">{researchName(project.researchId)}</p>
          {current && (
            <ResearchProgress
              points={researchPointsAt(
                {
                  countedFrom: Date.parse(project.countedFrom),
                  banked: project.bankedProgress,
                  points: current.points,
                },
                universities,
                now,
              )}
              goal={current.points}
            />
          )}
          {!project.completesAt && <p className="warn">On hold: no university is working.</p>}
          {project.completesAt && (
            <p className="muted">
              {Date.parse(project.completesAt) > now
                ? `${formatDuration(Date.parse(project.completesAt) - now)} left`
                : 'Finishing…'}
            </p>
          )}
        </section>
      )}
      <h3>Projects</h3>
      <ul className="build-menu">
        {[...definitions.research.values()].map((definition) => (
          <ResearchOption
            key={definition.id}
            definition={definition}
            completed={completed}
            inProgress={project?.researchId === definition.id}
            blocked={active.length === 0 || project !== null}
            durationMs={pointsPerHour > 0 ? (definition.points / pointsPerHour) * 3_600_000 : null}
            game={game}
          />
        ))}
      </ul>
    </>
  );
}

function ResearchProgress({ points, goal }: { points: number; goal: number }) {
  return (
    <>
      <progress max={goal} value={points} />
      <p>
        {points} / {goal} points
      </p>
    </>
  );
}

function ResearchOption({
  definition,
  completed,
  inProgress,
  blocked,
  durationMs,
  game,
}: {
  definition: ResearchDefinition;
  completed: ReadonlySet<string>;
  inProgress: boolean;
  /** No project can be started now, whichever it is. */
  blocked: boolean;
  durationMs: number | null;
  game: GameState;
}) {
  const { busy, error, run } = useCommand();
  const done = completed.has(definition.id);
  const missing = missingPrerequisites(definitions, definition.id, completed);
  const affordable = Object.entries(definition.cost).every(([id, n]) => (game.purse[id] ?? 0) >= n);
  return (
    <li className={done || missing.length > 0 ? 'build-option unavailable' : 'build-option'}>
      <div className="build-heading">
        <strong>{definition.name}</strong>
        {done ? (
          <span className="gain">Complete</span>
        ) : (
          <span className="muted">
            {definition.points} points{durationMs !== null && `, ${formatDuration(durationMs)}`}
          </span>
        )}
      </div>
      <p className="muted">{definition.description}</p>
      <p className="note">{effectText(definition)}</p>
      {!done && !inProgress && missing.length > 0 && (
        <p className="muted">Requires {missing.map(researchName).join(' and ')}</p>
      )}
      {!done && !inProgress && missing.length === 0 && (
        <div className="build-footer">
          <AmountList amounts={definition.cost} balances={game.purse} />
          <button
            type="button"
            disabled={busy || blocked || !affordable}
            title={!blocked && !affordable ? 'Not enough resources' : undefined}
            onClick={() => run(() => game.startResearch(definition.id))}
          >
            Research
          </button>
        </div>
      )}
      {error && <p className="form-error">{error}</p>}
    </li>
  );
}

/** What completing it does, derived from the definitions so it cannot be out of date. */
function effectText(definition: ResearchDefinition): string {
  const bonus = definition.productionBonus;
  const unlocks = [
    ...[...definitions.recipes.values()].filter((r) => r.requiresResearch === definition.id),
    ...[...definitions.buildings.values()].filter(
      (b) => b.construction.requiresResearch === definition.id,
    ),
  ].map((r) => r.name.toLowerCase());
  const { minutes: digInNormally } = definitions.config.battle.dugIn;
  return [
    bonus &&
      `+${bonus.percent}% ${bonus.resources.map((id) => assetName(id).toLowerCase()).join(', ')}`,
    definition.armySpeedPercent && `+${definition.armySpeedPercent}% army speed`,
    definition.defenceBonusPercent &&
      `+${definition.defenceBonusPercent}% defence near your capital`,
    definition.rangeBonus && `+${definition.rangeBonus} artillery range`,
    definition.supplyCapacityPercent &&
      `Armies carry ${definition.supplyCapacityPercent}% more supplies`,
    definition.digInMinutes &&
      `Dig in after ${definition.digInMinutes} minutes, not ${digInNormally}`,
    definition.convoySpeedPercent && `+${definition.convoySpeedPercent}% convoy speed`,
    definition.recoveryPercent &&
      `Hospitals save ${definition.recoveryPercent}% more of your lost soldiers`,
    unlocks.length > 0 && `Unlocks: ${unlocks.join(', ')}`,
  ]
    .filter(Boolean)
    .join('. ');
}
