# Modding: worked examples

Each example is data only, and has been checked against the schema. Every code block starts with the list it belongs in. Fields are explained in
[definitions.md](definitions.md) and [buildings.md](buildings.md).

## The steps, for any change

1. Edit the lists in [apps/shared/src/definitions](../../apps/shared/src/definitions).
2. `pnpm typecheck` finds misspelt fields, and `pnpm test --project unit` finds references to things that don't exist.
3. Restart the server and reload (or rebuild) the client. New goods and units are registered by themselves, without a migration.
4. Add a picture to the sprite sheet and [manifest.json](../../apps/client/public/assets/manifest.json), when you have one.
5. Try it in a world of your own: speed the clock up in the admin window, and give yourself materials with
   [`/api/admin/assets/adjust`](server.md#goods-and-coins-post-apiadminassetsadjust).

Changed numbers also apply to what already stands. Work in progress keeps the cost and times it started with.

## 1. A new food chain: bread

An item, a building and a recipe. The tag `food` is all it takes for people to eat it.

```ts
// ITEM_DEFINITIONS
{ id: 'bread', name: 'Bread', description: 'Keeps well, unlike fish.', tags: ['food'] }
```

```ts
// BUILDING_DEFINITIONS
{
  id: 'bakery',
  name: 'Bakery',
  description: 'Bakes bread from wheat.',
  tags: ['industry'],
  placement: { terrain: ['grassland', 'hills', 'desert'], deposit: null },
  construction: {
    cost: { wood: 80, iron: 20 },
    durationMinutes: 60,
    freeFirst: false,
    requiresBuilding: 'farm',
  },
  production: null,
  recipeMode: 'continuous',
  effects: null,
  health: 100,
}
```

```ts
// RECIPE_DEFINITIONS
{
  id: 'bread',
  name: 'Bread',
  madeAt: ['bakery'],
  inputs: { wheat: 10 },
  outputs: { bread: 25 },
  durationMinutes: 30,
  requiresResearch: null,
}
```

What you get without more work: a card with the recipe, hourly collection by warehouses, links to stores, power stations that speed it up
(because of the tag `industry`), and trade between players.

## 2. A new crop that is traded on the market

Add the resource, and its rate to the farm.

```ts
// RESOURCE_DEFINITIONS
{
  id: 'barley',
  name: 'Barley',
  description: 'Hardy, cheap, and good enough for cows.',
  category: 'organic',
  tags: ['animal_feed'],
  market: {
    basePrice: 2,
    depth: 300_000,
    spread: 0.015,
    volatility: 0.02,
    reversionDays: 7,
    season: { peakMonth: 4, amplitude: 0.06 },
  },
}
```

In the definition of `farm`: `baseRatePerHour: { potatoes: 20, wheat: 20, corn: 20, barley: 30 }`. Farms now offer it, chickens and cows eat it, and
the market sets up its price and stock at the next start.

**A new mineral** takes more: list it in `naturalResources` of a terrain, add it to the `deposit` and rates of the mine, give it a
`depositChance` in [generation.ts](../../packages/game-engine/src/world/generation.ts), and make a new map, or place deposits in Tiled.

## 3. A new unit, unlocked by research

```ts
// RESEARCH_DEFINITIONS
{
  id: 'assault_tactics',
  name: 'Assault Tactics',
  description: 'Trains grenadiers, and has all armies march a little faster.',
  points: 80,
  cost: { iron: 150, gold: 30 },
  prerequisites: ['explosives'],
  productionBonus: null,
  armySpeedPercent: 5,
}
```

```ts
// UNIT_DEFINITIONS
{
  id: 'grenadiers',
  name: 'Grenadiers',
  description: 'Storm buildings and dug-in positions.',
  kind: 'soft',
  line: 'front',
  attack: { soft: 7, armoured: 4 },
  health: 12,
  defence: 5,
  mobility: 1,
  siegePower: 5,
  supply: { per: 10, uses: ['ammunition'] },
  capturable: false,
}
```

```ts
// RECIPE_DEFINITIONS
{
  id: 'grenadiers',
  name: 'Grenadiers',
  madeAt: ['barracks'],
  inputs: { iron: 20, wood: 10, explosives: 2 },
  outputs: { grenadiers: 1 },
  durationMinutes: 20,
  requiresResearch: 'assault_tactics',
}
```

`siegePower: 5` is chosen on purpose: it is just enough for full damage to fortified buildings. Then weigh it against units of the same cost:
`pnpm battle:sim "grenadiers=1" "infantry=1" --budget 10000`.

## 4. Combining abilities: a lighthouse

Three abilities that exist, in a combination that does not. It sees armies and cargo, makes convoys faster between two lighthouses, and burns fuel for both.

```ts
// BUILDING_DEFINITIONS
{
  id: 'lighthouse',
  name: 'Lighthouse',
  description: 'Shows the way, and who else is on it.',
  placement: { terrain: ['grassland', 'hills', 'water'], deposit: null },
  construction: {
    cost: { iron: 120, copper: 60, coins: 500 },
    costMultiplier: 1.5,
    durationMinutes: 180,
    freeFirst: false,
  },
  production: null,
  effects: null,
  upkeep: { fuel: 1 },
  auras: [{ stat: 'convoy_speed', percent: 50, radius: 4 }],
  reveals: { radius: 8, what: ['armies', 'cargo'] },
  health: 150,
}
```

Without fuel both abilities stop. `costMultiplier` keeps one player from covering the map with them.

## 5. Changing how the game feels

| Aim                                         | What to change                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Shorter battles                             | `battle.damageRate` up, or `battle.roundMinutes` down (which also uses supplies faster)     |
| Attacking pays more                         | `dugIn.takenPercent`, `cover` of buildings and terrain bonuses down; `siege.lootPercent` up |
| Logistics decide wars                       | `supply.rounds` and `supply.withoutAmmunition` down                                         |
| Robbery is a living                         | `convoy.plunderPerUnit` up, `convoy.raidPauseMinutes` down                                  |
| A peaceful trading world                    | `convoy.raidRange` small, `battle.truceMinutes` high, more `depth` on the market            |
| Smaller empires                             | `costMultiplier` on mines and outposts, lower `territory.reach`                             |
| Islands that armies reach and convoys can't | `blocks: ['wheeled']` instead of both classes on that terrain                               |
| No random element in battles                | `battle.luck.max: 0`                                                                        |

## What needs code

A new kind of supplies, a third kind of unit beside soft and armoured, a new `stat` for auras, a new effect of research, and any ability with no field
yet. Add the field to the schema, the check to
[registry.ts](../../packages/game-engine/src/definitions/registry.ts) and the rule to the engine, so that every definition can use it. The abilities
in [auras.ts](../../packages/game-engine/src/buildings/auras.ts) are a good model.
