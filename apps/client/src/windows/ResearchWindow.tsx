import { useBuyingMissing } from '../dialogs/BuyMaterialsDialog';
import { canBuyMissing } from '../game/materials';
import { useMemo, useState, type ReactNode } from 'react';
import { missingPrerequisites, researchPointsAt } from '@vanguard/game-engine';
import type { ResearchDefinition, ResearchResponse } from '@vanguard/shared';
import { PayFrom } from '../components/PayFrom';
import { AmountList } from '../components/Assets';
import { assetName, definitions, researchName } from '../game/definitions';
import { formatDuration } from '../game/format';
import { layoutTechTree } from '../game/techTree';
import { useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Failure, Group, Meter } from '../ui/controls';
import { Icon } from '../ui/Icon';

const ALL = [...definitions.research.values()];
/** Of the tree, in px: a project, and the way from one to the next. */
const NODE = { width: 164, height: 44, across: 200, down: 54 };

type State = 'done' | 'current' | 'queued' | 'open' | 'locked';

/** What there is to discover, and what it leads to. */
export function ResearchTab() {
  const { game } = usePlay();
  return game.research ? <Research research={game.research} /> : <p className="muted">Loading…</p>;
}

function Research({ research }: { research: ResearchResponse }) {
  const { compact } = useUi();
  const completed = useMemo(
    () => new Set(research.completed.map((c) => c.researchId)),
    [research.completed],
  );
  // What is in progress or waiting will be complete before anything ordered now.
  const ahead = useMemo(
    () => new Set([...completed, ...orderedOf(research)]),
    [completed, research],
  );
  const stateOf = (d: ResearchDefinition): State =>
    completed.has(d.id)
      ? 'done'
      : research.project?.researchId === d.id
        ? 'current'
        : ahead.has(d.id)
          ? 'queued'
          : missingPrerequisites(definitions, d.id, ahead).length > 0
            ? 'locked'
            : 'open';
  const [chosenId, setChosenId] = useState<string | null>(
    () => research.project?.researchId ?? ALL.find((d) => stateOf(d) === 'open')?.id ?? null,
  );
  const chosen = definitions.research.get(chosenId ?? '');
  const node = (d: ResearchDefinition) => (
    <Project
      key={d.id}
      definition={d}
      state={stateOf(d)}
      selected={d.id === chosenId}
      onSelect={() => setChosenId(d.id)}
    />
  );
  const details = chosen && (
    <Details
      key={chosen.id}
      definition={chosen}
      state={stateOf(chosen)}
      ahead={ahead}
      research={research}
      onSelect={setChosenId}
    />
  );
  return (
    <>
      <Progress research={research} />
      {compact ? (
        (
          [
            ['open', 'You can start'],
            ['locked', 'Later'],
            ['done', 'Complete'],
          ] as const
        ).map(([state, title]) => {
          const list = ALL.filter((d) => stateOf(d) === state);
          return (
            list.length > 0 && (
              <Group key={state} title={title}>
                <ul className="tech-list">
                  {list.map((d) => (
                    <li key={d.id}>
                      {node(d)}
                      {d.id === chosenId && details}
                    </li>
                  ))}
                </ul>
              </Group>
            )
          );
        })
      ) : (
        <div className="tech">
          <Tree stateOf={stateOf} node={node} />
          {details}
        </div>
      )}
    </>
  );
}

/** The project in hand, and how fast it goes. */
function Progress({ research }: { research: ResearchResponse }) {
  const { game } = usePlay();
  const { startPlacing } = useUi();
  const now = useNow();
  const universities = research.universities.map((u) => ({
    ...u,
    activeFrom: Date.parse(u.activeFrom),
  }));
  const active = universities.filter((u) => u.activeFrom <= now);
  const { project, queue } = research;
  const current = project && definitions.research.get(project.researchId);
  if (active.length === 0 && !project) {
    const damaged = game.ownBuildings.some(
      (b) => b.damagedAt && definitions.buildings.get(b.buildingType)?.research,
    );
    const university = [...definitions.buildings.values()].find((d) => d.research);
    return (
      <div className="notice">
        <span>
          {universities.length > 0
            ? 'Your first university is still under construction.'
            : damaged
              ? 'Your university is damaged. Repair it to go on.'
              : 'Research needs a university.'}
        </span>
        {universities.length === 0 && !damaged && university && (
          <button type="button" className="btn small" onClick={() => startPlacing(university.id)}>
            Build a {university.name.toLowerCase()}
          </button>
        )}
      </div>
    );
  }
  if (!project || !current) {
    return (
      <div className="notice">
        <span className="warn">No project. Choose one below.</span>
        <span className="number">{speedOfResearch(research, now)} points/h</span>
      </div>
    );
  }
  const points = researchPointsAt(
    {
      countedFrom: Date.parse(project.countedFrom),
      banked: project.bankedProgress,
      points: current.points,
    },
    universities,
    now,
  );
  const left = project.completesAt ? Date.parse(project.completesAt) - now : null;
  return (
    <div className="timed">
      <div className="timed-label">
        <strong>{current.name}</strong>
        <span className="number">
          {points}/{current.points}
          {' · '}
          {left === null
            ? 'on hold: no university works'
            : left > 0
              ? formatDuration(left)
              : 'finishing…'}
        </span>
      </div>
      <Meter label={current.name} value={points / current.points} tone="info" />
      {queue.length > 0 && (
        <ol className="bullets" aria-label="Waiting">
          {queue.map((waiting) => (
            <li key={waiting.researchId}>
              Then {researchName(waiting.researchId)}
              {waiting.completesAt && (
                <span className="muted">
                  {' '}
                  · done in {formatDuration(Date.parse(waiting.completesAt) - now)}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** What has been ordered and is not complete: the project, and what waits for it. */
const orderedOf = ({ project, queue }: ResearchResponse): string[] =>
  [...(project ? [project] : []), ...queue].map((p) => p.researchId);

const speedOfResearch = (research: ResearchResponse, now: number) =>
  research.universities
    .filter((u) => Date.parse(u.activeFrom) <= now)
    .reduce((sum, u) => sum + u.pointsPerHour, 0);

function Tree({
  stateOf,
  node,
}: {
  stateOf: (d: ResearchDefinition) => State;
  node: (d: ResearchDefinition) => ReactNode;
}) {
  const tree = useMemo(() => layoutTechTree(ALL), []);
  const at = (n: { column: number; row: number }) => ({
    left: n.column * NODE.across,
    top: n.row * NODE.down,
  });
  const width = (tree.columns - 1) * NODE.across + NODE.width;
  const height = (tree.rows - 1) * NODE.down + NODE.height;
  return (
    <div className="tech-scroll">
      <div className="tech-tree" style={{ width, height }}>
        <svg width={width} height={height} aria-hidden>
          {tree.edges.map(({ from, to }) => {
            const a = at(from);
            const b = at(to);
            const x1 = a.left + NODE.width;
            const y1 = a.top + NODE.height / 2;
            const y2 = b.top + NODE.height / 2;
            const half = (b.left - x1) / 2;
            return (
              <path
                key={`${from.definition.id}:${to.definition.id}`}
                className={stateOf(from.definition) === 'done' ? 'done' : undefined}
                d={`M${x1} ${y1}h${half}V${y2}h${half}`}
              />
            );
          })}
        </svg>
        {tree.nodes.map((n) => (
          <div
            key={n.definition.id}
            className="tech-place"
            style={{ ...at(n), width: NODE.width, height: NODE.height }}
          >
            {node(n.definition)}
          </div>
        ))}
      </div>
      {tree.single.length > 0 && <div className="tech-single">{tree.single.map(node)}</div>}
    </div>
  );
}

const STATE_ICON = {
  done: 'check',
  current: 'clock',
  queued: 'clock',
  open: 'research',
  locked: 'lock',
} as const;
const STATE_LABEL: Record<State, string> = {
  done: 'complete',
  current: 'in progress',
  queued: 'waiting',
  open: 'can be started',
  locked: 'needs other research first',
};

function Project({
  definition,
  state,
  selected,
  onSelect,
}: {
  definition: ResearchDefinition;
  state: State;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className={`tech-node ${state}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <Icon name={STATE_ICON[state]} size={16} />
      <span>{definition.name}</span>
      <span className="visually-hidden">, {STATE_LABEL[state]}</span>
    </button>
  );
}

function Details({
  definition: d,
  state,
  ahead,
  research,
  onSelect,
}: {
  definition: ResearchDefinition;
  state: State;
  /** What is complete, in progress or waiting. */
  ahead: ReadonlySet<string>;
  research: ResearchResponse;
  onSelect: (id: string) => void;
}) {
  const { game } = usePlay();
  const now = useNow();
  const { busy, error, run } = useCommand();
  const speed = speedOfResearch(research, now);
  const affordable = Object.entries(d.cost).every(([id, n]) => (game.purse[id] ?? 0) >= n);
  const buyable = !affordable && canBuyMissing(d.cost, game.purse, game.ownBuildings);
  const { attempt, dialog } = useBuyingMissing();
  const missing = missingPrerequisites(definitions, d.id, ahead);
  const { queueLength } = definitions.config.research;
  const full = research.project !== null && research.queue.length >= queueLength;
  const why = full
    ? `Only ${queueLength} projects can wait`
    : speed === 0
      ? 'It needs a university that works'
      : affordable || buyable
        ? null
        : 'Not enough resources';
  return (
    <section className="tech-details" aria-label={d.name}>
      <h3>{d.name}</h3>
      <p className="muted">{d.description}</p>
      <ul className="bullets gain">
        {effectsOf(d).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {state === 'done' && <p className="gain">Complete</p>}
      {state === 'queued' && <p className="gain">Waiting for its turn, and paid for</p>}
      {missing.length > 0 && (
        <p>
          Needs{' '}
          {missing.map((id, i) => (
            <span key={id}>
              {i > 0 && ', '}
              <button type="button" className="link" onClick={() => onSelect(id)}>
                {researchName(id)}
              </button>
            </span>
          ))}
        </p>
      )}
      {(state === 'open' || state === 'locked') && (
        <>
          <AmountList amounts={d.cost} balances={game.purse} />
          <PayFrom cost={d.cost} />
          <p className="with-icon muted">
            <Icon name="clock" size={14} />
            {d.points} points
            {speed > 0 && `, ${formatDuration((d.points / speed) * 3_600_000)}`}
          </p>
        </>
      )}
      {state === 'open' && (
        <>
          <button
            type="button"
            className="btn primary"
            disabled={busy || why !== null}
            onClick={() => run(() => attempt((buy) => game.startResearch(d.id, buy)))}
          >
            {research.project ? 'Queue research' : 'Start research'}
          </button>
          {why && <small className="muted">{why}</small>}
          {!why && buyable && (
            <small className="muted">You lack some of it. The market may have the rest.</small>
          )}
          <Failure message={error} />
        </>
      )}
      {dialog}
    </section>
  );
}

/** What completing it does, derived from the definitions so it cannot be out of date. */
function effectsOf(definition: ResearchDefinition): string[] {
  const bonus = definition.productionBonus;
  const unlocks = [
    ...[...definitions.recipes.values()].filter((r) => r.requiresResearch === definition.id),
    ...[...definitions.buildings.values()].filter(
      (b) => b.construction.requiresResearch === definition.id,
    ),
  ].map((r) => r.name.toLowerCase());
  const { minutes: digInNormally } = definitions.config.battle.dugIn;
  const lines = [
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
    definition.convoyLimit && `${definition.convoyLimit} more convoys or convoy schedules`,
    definition.recoveryPercent &&
      `Hospitals save ${definition.recoveryPercent}% more of your lost soldiers`,
    unlocks.length > 0 && `Unlocks ${unlocks.join(', ')}`,
  ];
  return lines.filter((line) => typeof line === 'string');
}
