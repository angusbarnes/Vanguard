/**
 * Fights two armies against each other many times, to see which wins and how.
 * No retreats, reinforcements or supplies: the combat rules alone.
 *
 *   pnpm battle:sim "infantry=100" "cavalry=60"
 *   pnpm battle:sim "machine_gunners=40" "infantry=80" --a dugIn,terrain=hills
 *   pnpm battle:sim "tank=1" "anti_tank=1" --budget 4000 --b dugIn,cover=40,stance=hold
 *
 * With --budget both armies cost that much, and the numbers given are shares of
 * it. --trials sets how many battles are fought (200).
 */
import { parseArgs } from 'node:util';
import {
  armyFor,
  createRandom,
  duel,
  loadDefaultDefinitions,
  unitCost,
  unitTotal,
  type Situation,
  type Stance,
} from '@vanguard/game-engine';

const registry = loadDefaultDefinitions();

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    a: { type: 'string' },
    b: { type: 'string' },
    budget: { type: 'string' },
    trials: { type: 'string', default: '200' },
  },
});

function parseArmy(text: string): Record<string, number> {
  return Object.fromEntries(
    text.split(',').map((part) => {
      const [id = '', n = '1'] = part.split('=');
      if (!registry.units.has(id)) {
        throw new Error(`No unit "${id}". Units: ${[...registry.units.keys()].join(', ')}`);
      }
      return [id, Number(n)];
    }),
  );
}

function parseSituation(text = ''): Situation {
  const situation: Situation = {};
  for (const part of text.split(',').filter(Boolean)) {
    const [key, value = ''] = part.split('=');
    if (key === 'dugIn') situation.dugIn = true;
    else if (key === 'terrain') situation.terrain = value;
    else if (key === 'stance') situation.stance = value as Stance;
    else if (key === 'cover') situation.cover = Number(value);
    else if (key === 'capital') situation.capital = Number(value);
    else throw new Error(`Unknown setting "${key}": dugIn, terrain, stance, cover, capital`);
  }
  return situation;
}

if (positionals.length !== 2) {
  console.error('Usage: pnpm battle:sim <army> <army> [--a settings] [--b settings]');
  console.error(`Units: ${[...registry.units.keys()].join(', ')}`);
  process.exit(1);
}
const budget = values.budget ? Number(values.budget) : null;
const [a, b] = positionals.map((text, i) => {
  const shares = parseArmy(text);
  return {
    units: budget ? armyFor(registry, budget, shares) : shares,
    situation: parseSituation(i === 0 ? values.a : values.b),
  };
});
const trials = Number(values.trials);

const wins = [0, 0, 0];
let rounds = 0;
const left = [0, 0];
for (let seed = 1; seed <= trials; seed++) {
  const result = duel(registry, a!, b!, createRandom(seed));
  wins[result.winner]!++;
  rounds += result.rounds;
  result.survivors.forEach((units, i) => (left[i]! += unitTotal(units)));
}

const percent = (n: number) => `${Math.round((100 * n) / trials)}%`;
[a!, b!].forEach((army, i) => {
  const cost = Object.entries(army.units).reduce(
    (sum, [id, n]) => sum + n * unitCost(registry, id),
    0,
  );
  console.log(
    `${i === 0 ? 'A' : 'B'}: ${JSON.stringify(army.units)}  costs ${Math.round(cost)}, ` +
      `wins ${percent(wins[i + 1]!)}, ${(left[i]! / trials).toFixed(1)} units left on average`,
  );
});
console.log(
  `Neither: ${percent(wins[0]!)}. Average length: ${(rounds / trials).toFixed(0)} rounds ` +
    `of ${registry.config.battle.roundMinutes} minutes.`,
);
