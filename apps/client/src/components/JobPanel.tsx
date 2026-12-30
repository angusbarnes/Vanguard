import { useState } from 'react';
import { jobTotals, recipesFor, type GameClock } from '@vanguard/game-engine';
import type { OwnedBuilding, RecipeDefinition } from '@vanguard/shared';
import { isStopped } from '../game/contents';
import { buildingDefinition, definitions, researchName } from '../game/definitions';
import { formatDuration } from '../game/format';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { AmountList, AssetIcon } from './Assets';
import { ProgressLine } from './ProgressLine';

/** What a factory or barracks is making, or else what it could make. */
export function JobPanel({
  building,
  game,
  clock,
}: {
  building: OwnedBuilding;
  game: GameState;
  clock: GameClock;
}) {
  const { job } = building;
  const recruits = buildingDefinition(building.buildingType)?.garrison !== undefined;
  if (job) {
    const name = definitions.recipes.get(job.recipeId)?.name ?? job.recipeId;
    return (
      <ProgressLine
        label={`${recruits ? 'Recruiting' : 'Making'} ${job.quantity} × ${name}`}
        startedAt={job.startedAt}
        completesAt={job.completesAt}
        clock={clock}
        stoppedAt={
          isStopped(building) && building.damagedAt ? Date.parse(building.damagedAt) : null
        }
      />
    );
  }
  if (isStopped(building))
    return <p className="muted">Nothing can be made here until it is repaired.</p>;
  return (
    <ul className="build-menu">
      {recipesFor(definitions, building.buildingType).map((recipe) => (
        <RecipeOption
          key={recipe.id}
          recipe={recipe}
          buildingId={building.id}
          verb={recruits ? 'Recruit' : 'Make'}
          game={game}
        />
      ))}
    </ul>
  );
}

function RecipeOption({
  recipe,
  buildingId,
  verb,
  game,
}: {
  recipe: RecipeDefinition;
  buildingId: string;
  verb: string;
  game: GameState;
}) {
  const { busy, error, run } = useCommand();
  const [text, setText] = useState('1');
  const max = definitions.config.maxJobQuantity;
  const quantity = /^\d+$/.test(text) ? Number(text) : 0;
  const valid = quantity >= 1 && quantity <= max;
  const { inputs, outputs, durationMs } = jobTotals(recipe, valid ? quantity : 1);

  const { requiresResearch } = recipe;
  const locked =
    requiresResearch !== null &&
    !game.research?.completed.some((c) => c.researchId === requiresResearch);
  const affordable = Math.min(
    max,
    ...Object.entries(recipe.inputs).map(([id, n]) => Math.floor((game.balances[id] ?? 0) / n)),
  );

  return (
    <li className={locked ? 'build-option unavailable' : 'build-option'}>
      <div className="build-heading">
        <span className="amount">
          {Object.keys(outputs).map((id) => (
            <AssetIcon key={id} id={id} />
          ))}
          <strong>{recipe.name}</strong>
        </span>
        <span className="muted">{formatDuration(durationMs)}</span>
      </div>
      {locked ? (
        <p className="muted">Requires research: {researchName(requiresResearch)}</p>
      ) : (
        <>
          <p className="recipe-line">
            <AmountList amounts={inputs} balances={game.balances} />
            <span className="recipe-result">
              <span aria-label="makes">→</span>
              <AmountList amounts={outputs} />
            </span>
          </p>
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => game.startJob(buildingId, { recipeId: recipe.id, quantity }));
            }}
          >
            <input
              type="number"
              min={1}
              max={max}
              value={text}
              aria-label={`Quantity of ${recipe.name}`}
              onChange={(e) => setText(e.target.value)}
            />
            <button
              type="button"
              className="small"
              disabled={affordable < 1}
              onClick={() => setText(String(affordable))}
            >
              Max
            </button>
            <span className="hud-spacer" />
            <button
              type="submit"
              disabled={busy || !valid || quantity > affordable}
              title={quantity > affordable ? 'Not enough resources' : undefined}
            >
              {verb}
            </button>
          </form>
          {error && <p className="form-error">{error}</p>}
        </>
      )}
    </li>
  );
}
