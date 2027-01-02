import { useState } from 'react';
import { jobTotals, recipesFor, timesAffordable } from '@vanguard/game-engine';
import type { AssetBalances, OwnedBuilding, RecipeDefinition } from '@vanguard/shared';
import { AmountList } from '../components/Assets';
import { Timed } from '../components/Timed';
import { boostOf } from '../game/abilities';
import { isStopped } from '../game/contents';
import { buildingDefinition, definitions, researchName } from '../game/definitions';
import { formatAmounts, formatDuration } from '../game/format';
import { COINS } from '../game/bank';
import { suppliesAt } from '../game/stores';
import { useAct, usePlay } from '../state/play';
import type { GameState } from '../state/useGame';
import { Group, Segmented } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Quantity } from '../ui/Quantity';
import { Slot } from '../ui/Slot';

const isUnlocked = ({ requiresResearch }: RecipeDefinition, game: GameState) =>
  requiresResearch === null ||
  !!game.research?.completed.some((c) => c.researchId === requiresResearch);

/**
 * What a factory or barracks makes: the work in hand, the recipes as slots, and
 * the terms of the chosen one. A batch is a number of pieces; a building that
 * works continuously repeats one recipe while it has what it needs.
 */
export function Production({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  const definition = buildingDefinition(building.buildingType);
  const recipeMode = definition?.recipeMode ?? 'batch';
  const [wantsRepeat, setWantsRepeat] = useState(false);
  const repeats =
    recipeMode === 'continuous' ||
    (recipeMode === 'either' && (wantsRepeat || building.continuousRecipeId !== null));
  const recipes = recipesFor(definitions, building.buildingType);
  const unlocked = recipes.filter((r) => isUnlocked(r, game));
  const [chosenId, setChosenId] = useState<string | null>(building.continuousRecipeId);
  const chosen = recipes.find((r) => r.id === chosenId) ?? unlocked[0] ?? recipes[0];

  const { job, continuousRecipeId } = building;
  const repeated = definitions.recipes.get(continuousRecipeId ?? '');
  const recruits = definition?.garrison !== undefined;
  const stopped = isStopped(building);
  const making = job && (definitions.recipes.get(job.recipeId)?.name ?? job.recipeId);
  return (
    <Group
      title={recruits ? 'Recruit' : 'Make'}
      hint="Materials come from your inventory and from warehouses around it that supply, or from the store that it draws from. Finished goods wait here until a store or you collect them."
    >
      {job && (
        <Timed
          label={`${job.quantity > 1 || !repeats ? `${job.quantity} × ` : ''}${making}`}
          startedAt={job.startedAt}
          completesAt={job.completesAt}
          stoppedAt={stopped && building.damagedAt ? Date.parse(building.damagedAt) : null}
        />
      )}
      {job && repeats && !repeated && <p className="muted">Stops when this is finished.</p>}
      {!job && repeated && !stopped && (
        <p className="warn">
          Waits for {formatAmounts(repeated.inputs)} to make {repeated.name.toLowerCase()}.
        </p>
      )}
      {recipeMode === 'either' && (
        <Segmented
          label="How it works"
          disabled={busy}
          value={repeats ? 'repeat' : 'batch'}
          options={[
            { id: 'batch', label: 'A batch' },
            { id: 'repeat', label: 'Keep going' },
          ]}
          onChange={(next) => {
            setWantsRepeat(next === 'repeat');
            if (next === 'batch' && continuousRecipeId) {
              void act(() => game.setRecipe(building.id, null));
            }
          }}
        />
      )}
      {stopped ? (
        <p className="warn">Nothing can be made here until it is repaired.</p>
      ) : (
        // A batch has to be finished before the next one, so there is nothing to choose.
        (repeats || !job) && (
          <>
            <div className="slot-grid" role="group" aria-label="Recipes">
              {recipes.map((r) => (
                <Slot
                  key={r.id}
                  id={Object.keys(r.outputs)[0] ?? r.id}
                  name={r.name}
                  empty={!isUnlocked(r, game)}
                  selected={r.id === chosen?.id}
                  {...(!isUnlocked(r, game) && { badge: <Icon name="lock" size={14} /> })}
                  {...(r.id === continuousRecipeId && { badge: <Icon name="play" size={14} /> })}
                  onClick={() => setChosenId(r.id)}
                />
              ))}
            </div>
            {chosen && (
              <Terms
                key={chosen.id}
                recipe={chosen}
                building={building}
                repeats={repeats}
                verb={recruits ? 'Recruit' : 'Make'}
              />
            )}
          </>
        )
      )}
    </Group>
  );
}

function Terms({
  recipe,
  building,
  repeats,
  verb,
}: {
  recipe: RecipeDefinition;
  building: OwnedBuilding;
  repeats: boolean;
  verb: string;
}) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  const [wanted, setWanted] = useState(1);
  const { requiresResearch } = recipe;
  if (!isUnlocked(recipe, game) && requiresResearch) {
    return (
      <p className="muted">
        {recipe.name} needs research: {researchName(requiresResearch)}
      </p>
    );
  }
  const supplies: AssetBalances = {
    ...suppliesAt(game.balances, game.ownBuildings, building),
    [COINS]: game.coins,
  };
  const max = definitions.config.maxJobQuantity;
  const affordable = timesAffordable(definitions, recipe.inputs, supplies, max);
  const quantity = repeats ? 1 : Math.max(1, Math.min(wanted, affordable));
  const speed = boostOf(building, 'work_speed');
  const { inputs, outputs, durationMs } = jobTotals(recipe, quantity, speed);
  const active = building.continuousRecipeId === recipe.id;
  return (
    <div className="terms">
      <div className="exchange">
        <AmountList amounts={inputs} balances={supplies} />
        <Icon name="march" size={16} />
        <AmountList amounts={outputs} />
        <span className="number">
          {formatDuration(durationMs)}
          {repeats && ' each'}
        </span>
      </div>
      {repeats ? (
        <button
          type="button"
          className={active ? 'btn' : 'btn primary'}
          disabled={busy}
          onClick={() => act(() => game.setRecipe(building.id, active ? null : recipe.id))}
        >
          {active ? 'Stop' : `Keep making ${recipe.name.toLowerCase()}`}
        </button>
      ) : (
        <>
          {affordable > 1 && (
            <Quantity
              label={recipe.name}
              value={quantity}
              min={1}
              max={affordable}
              onChange={setWanted}
            />
          )}
          <button
            type="button"
            className="btn primary"
            disabled={busy || affordable < 1}
            onClick={() => act(() => game.startJob(building.id, { recipeId: recipe.id, quantity }))}
          >
            {affordable < 1 ? 'Not enough materials' : `${verb} ${quantity.toLocaleString()}`}
          </button>
        </>
      )}
    </div>
  );
}
