import { useState } from 'react';
import { jobTotals, recipesFor, timesAffordable, type GameClock } from '@vanguard/game-engine';
import type { AssetBalances, OwnedBuilding, RecipeDefinition } from '@vanguard/shared';
import { boostOf } from '../game/abilities';
import { isStopped } from '../game/contents';
import { buildingDefinition, definitions, researchName } from '../game/definitions';
import { formatAmounts, formatDuration } from '../game/format';
import { suppliesAt } from '../game/stores';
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
  const mode = buildingDefinition(building.buildingType)?.recipeMode ?? 'batch';
  if (mode === 'continuous') {
    return <ContinuousPanel building={building} game={game} clock={clock} />;
  }
  if (mode === 'either') return <EitherPanel building={building} game={game} clock={clock} />;
  return <BatchPanel building={building} game={game} clock={clock} />;
}

interface Props {
  building: OwnedBuilding;
  game: GameState;
  clock: GameClock;
}

/** A building that takes batches, or repeats one recipe if the player prefers that. */
function EitherPanel(props: Props) {
  const { building, game } = props;
  const [wanted, setWanted] = useState(false);
  const { busy, error, run } = useCommand();
  const continuous = wanted || building.continuousRecipeId !== null;
  return (
    <>
      <label className="check-line">
        <input
          type="checkbox"
          checked={continuous}
          disabled={busy}
          onChange={(e) => {
            setWanted(e.target.checked);
            if (!e.target.checked && building.continuousRecipeId) {
              void run(() => game.setRecipe(building.id, null));
            }
          }}
        />
        Continuous production
      </label>
      {error && <p className="form-error">{error}</p>}
      {continuous ? <ContinuousPanel {...props} /> : <BatchPanel {...props} />}
    </>
  );
}

function BatchPanel({ building, game, clock }: Props) {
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
          speedPercent={boostOf(building, 'work_speed')}
          supplies={suppliesAt(game.balances, game.ownBuildings, building)}
          verb={recruits ? 'Recruit' : 'Make'}
          game={game}
        />
      ))}
    </ul>
  );
}

/** A building that repeats one recipe: what it is set to, and what else it could make. */
function ContinuousPanel({ building, game, clock }: Props) {
  const { busy, error, run } = useCommand();
  const supplies = suppliesAt(game.balances, game.ownBuildings, building);
  const { job, continuousRecipeId } = building;
  const chosen = definitions.recipes.get(continuousRecipeId ?? '');
  const making = job && (definitions.recipes.get(job.recipeId)?.name ?? job.recipeId);
  const stopped = isStopped(building);
  const speed = boostOf(building, 'work_speed');
  return (
    <>
      {job && (
        <ProgressLine
          label={`Making ${job.quantity > 1 ? `${job.quantity} × ` : ''}${making}`}
          startedAt={job.startedAt}
          completesAt={job.completesAt}
          clock={clock}
          stoppedAt={stopped && building.damagedAt ? Date.parse(building.damagedAt) : null}
        />
      )}
      {!job && chosen && !stopped && (
        <p className="warn">
          Waiting for {formatAmounts(chosen.inputs)} to make {chosen.name.toLowerCase()}.
        </p>
      )}
      {job && !chosen && <p className="muted">Stops when this is finished.</p>}
      <ul className="build-menu">
        {recipesFor(definitions, building.buildingType).map((recipe) => {
          const active = recipe.id === continuousRecipeId;
          const { requiresResearch } = recipe;
          const locked = !isUnlocked(recipe, game);
          return (
            <li key={recipe.id} className={locked ? 'build-option unavailable' : 'build-option'}>
              <RecipeHeading
                recipe={recipe}
                duration={`${formatDuration(jobTotals(recipe, 1, speed).durationMs)} each`}
              />
              {locked && requiresResearch ? (
                <p className="muted">Requires research: {researchName(requiresResearch)}</p>
              ) : (
                <div className="build-footer">
                  <span className="recipe-line">
                    <AmountList amounts={recipe.inputs} balances={supplies} />
                    <span className="recipe-result">
                      <span aria-label="makes">→</span>
                      <AmountList amounts={recipe.outputs} />
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run(() => game.setRecipe(building.id, active ? null : recipe.id))
                    }
                  >
                    {active ? 'Stop' : 'Start'}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted">Keeps going, one at a time, while you have what it needs.</p>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

const isUnlocked = ({ requiresResearch }: RecipeDefinition, game: GameState) =>
  requiresResearch === null ||
  !!game.research?.completed.some((c) => c.researchId === requiresResearch);

function RecipeHeading({ recipe, duration }: { recipe: RecipeDefinition; duration: string }) {
  return (
    <div className="build-heading">
      <span className="amount">
        {Object.keys(recipe.outputs).map((id) => (
          <AssetIcon key={id} id={id} />
        ))}
        <strong>{recipe.name}</strong>
      </span>
      <span className="muted">{duration}</span>
    </div>
  );
}

function RecipeOption({
  recipe,
  buildingId,
  speedPercent,
  supplies,
  verb,
  game,
}: {
  recipe: RecipeDefinition;
  buildingId: string;
  /** How much faster the building works, thanks to those around it. */
  speedPercent: number;
  /** What the building can use. */
  supplies: AssetBalances;
  verb: string;
  game: GameState;
}) {
  const { busy, error, run } = useCommand();
  const [text, setText] = useState('1');
  const max = definitions.config.maxJobQuantity;
  const quantity = /^\d+$/.test(text) ? Number(text) : 0;
  const valid = quantity >= 1 && quantity <= max;
  const { inputs, outputs, durationMs } = jobTotals(recipe, valid ? quantity : 1, speedPercent);

  const { requiresResearch } = recipe;
  const locked = !isUnlocked(recipe, game);
  const affordable = timesAffordable(definitions, recipe.inputs, supplies, max);

  return (
    <li className={locked ? 'build-option unavailable' : 'build-option'}>
      <RecipeHeading recipe={recipe} duration={formatDuration(durationMs)} />
      {locked && requiresResearch ? (
        <p className="muted">Requires research: {researchName(requiresResearch)}</p>
      ) : (
        <>
          <p className="recipe-line">
            <AmountList amounts={inputs} balances={supplies} />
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
