# Definition files

Everything that exists in the game is an entry in a list. Adding an entry is usually all it takes: the server checks it, stores it as an
asset, and the interface shows it with costs, abilities and buttons worked out from its fields.

All files are in [apps/shared/src/definitions](../../apps/shared/src/definitions). Their fields are described in
[schemas/definitions.ts](../../apps/shared/src/schemas/definitions.ts), so your editor helps with names and types.

| File                               | Holds                                                             | Reference                                 |
| ---------------------------------- | ----------------------------------------------------------------- | ----------------------------------------- |
| `buildings.ts`                     | Buildings and their abilities                                     | [buildings.md](buildings.md)              |
| `terrain.ts`                       | Terrain                                                           | [Terrain](#terrain)                       |
| `tags.ts`                          | Categories of goods and buildings                                 | [Tags](#tags)                             |
| `resources.ts`                     | Raw materials and crops, their market, and the grades of deposits | [Resources](#resources)                   |
| `items.ts`                         | Manufactured goods                                                | [Items](#items)                           |
| `units.ts`                         | Units                                                             | [Units](#units)                           |
| `recipes.ts`                       | What buildings can make from what                                 | [Recipes](#recipes)                       |
| `research.ts`                      | Research projects                                                 | [Research](#research)                     |
| `trophies.ts`                      | Kinds of trophies                                                 | [Names and trophies](#names-and-trophies) |
| `army-names.ts`, `battle-names.ts` | Sizes and names of armies, names of battles                       | [Names and trophies](#names-and-trophies) |
| `game-config.ts`                   | Rules for the whole world                                         | [game-config.md](game-config.md)          |

## Ground rules

- **Ids** are lowercase `snake_case`. Resources, items, units, buildings, trophies and the currency share **one** set of ids, so a unit
  can't be called `mine`.
- **Never rename an id of a world in use.** Saved goods, buildings and jobs refer to it. Change `name` instead, which is only for display.
- **Amounts** are positive whole numbers: `{ iron: 20, coins: 100 }`.
- **Needs** may also ask for a tag, with `#` in front: `{ '#animal_feed': 10 }` takes any goods with that tag. Tags work in recipe inputs,
  upkeep, auras (building tags) and `population.eats`. They don't work in building or research **costs**, or in anything a building **gives**.
- **Times** are in game minutes, **distances** in tiles.
- **Leave out** optional fields you don't need. A field that may be `null` in the schema has to be written down, as `null`.
- **Checked at start.** The server lists everything that is wrong and refuses to start. The same check runs in the tests:
  `pnpm test --project unit`.

## Removing something

Take the entry out of its list, along with everything that refers to it. What players own of it stays in the database, marked as retired, and
comes back if you add the entry again. Don't remove a **building** or a **unit** that a world in use still has, because the rules can no
longer work out what it does. Make it impossible to build instead: give it a research requirement that leads nowhere, or remove its recipe.

## Terrain

```ts
{
  id: 'hills',
  name: 'Hills',
  description: '…',
  constructionPolicy: 'general',
  naturalResources: ['iron', 'copper', 'gold'],
  landCost: 1.5,
  battle: { softCoverPercent: 20, armouredCoverPercent: 20, armouredPenaltyPercent: 0 },
}
```

| Field                | Meaning                                                                                                                                                                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `constructionPolicy` | `none`: nothing can be built, and listing it in a building is an error. `general` and `restricted` **do the same in the rules**: a building stands only on terrain it lists. `restricted` tells players in the interface that only special buildings fit |
| `naturalResources`   | Deposits that maps may have here. Used to generate and check maps                                                                                                                                                                                        |
| `landCost`           | Reach of a capital or outpost that crossing one tile uses up. At least 1. High values make natural borders                                                                                                                                               |
| `blocks`             | Movement classes that can't cross it. Armies are `foot`, convoys `wheeled` (`GAME_CONFIG`). `['wheeled']` alone makes ground that armies cross and convoys can't                                                                                         |
| `battle`             | Percent less damage that soft and armoured units take here, and percent less that armoured units deal. Left out: no effect                                                                                                                               |

New terrain also needs a place on a map: a tile in `maps/<key>/terrain.tsj`, and a band in the generator settings if it is to be generated.

## Tags

`{ id: 'food', name: 'Food', description: 'Whatever people eat.' }`. A tag must be used by at least one thing. Goods list tags in their `tags`, and
so do buildings. Keep tags for goods apart from tags for buildings: where goods are needed only goods count, and for auras only buildings.

When a need names several things, exact ids are served before tags, so that a tag does not use up what something else asked for.

## Resources

What comes out of the ground or grows. Only resources can be extracted by `production`, be a crop, or be traded on the market.

| Field      | Meaning                                                        |
| ---------- | -------------------------------------------------------------- |
| `category` | `mineral` or `organic`, for grouping in the interface          |
| `tags`     | Such as `['food']`, which is all it takes for people to eat it |
| `market`   | Left out, the market does not trade in it                      |

### `market`

```ts
market: {
  basePrice: 4, depth: 240_000, spread: 0.015, volatility: 0.008, reversionDays: 5,
  season: { peakMonth: 6, amplitude: 0.05 },
}
```

| Field           | Meaning                                                                                                                                                              |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `basePrice`     | The normal price of one                                                                                                                                              |
| `depth`         | How much players must sell to bring the price half-way to its floor. The main dial for **how much money a commodity can create**. Merchants keep half of it in stock |
| `spread`        | How much more the market asks than it pays: 0.02 is 2%. Must be larger than `market.maxStepPercent`                                                                  |
| `volatility`    | How far the price typically moves in a real day: 0.035 is 3.5%                                                                                                       |
| `reversionDays` | Real days in which half of a drift away from normal is undone                                                                                                        |
| `season`        | Highest in the middle of `peakMonth` (1 to 12, real calendar) by `amplitude`, and as much lower half a year later                                                    |

How these work together is in [economy.md](../economy.md#the-market).

### Grades of deposits

`ABUNDANCE_GRADE_DEFINITIONS` in the same file: `{ id, name, rank, productionMultiplier }`. `rank` orders them and must be unique.
_Oregasmic_ (×2.5) is never generated, for maps made by hand.

## Items

`{ id, name, description, tags? }`. Made by recipes. They can be traded between players and by trade orders with players, but not on the market.

Three ids have a part in the rules: `ammunition`, `fuel` and `shells` are what units use. A new kind of supplies needs code.

## Units

```ts
{
  id: 'armoured_car', name: 'Armoured Car', description: 'Fast armour that flanks and runs down guns.',
  kind: 'armoured', line: 'front',
  attack: { soft: 14, armoured: 4 }, health: 30, defence: 10,
  mobility: 2, siegePower: 2, flanker: true,
  supply: { per: 10, uses: ['ammunition', 'fuel'] },
  capturable: true,
}
```

| Field                | Meaning                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `kind`               | `soft` or `armoured`: which attack value of enemies counts against it, and which terrain bonus it gets                        |
| `line`               | `front` takes the fire first and screens the `rear`                                                                           |
| `health`             | Total damage it stands                                                                                                        |
| `attack`             | Per round against each kind. Multiplied by `battle.damageRate`                                                                |
| `defence`            | Damage taken is × `10 / (10 + defence)`: 5 takes 67%, 10 half, 25 29%                                                         |
| `mobility`           | Speed compared to infantry. An army has the **average** of its units                                                          |
| `siegePower`         | Against buildings. Below 5 it does a quarter against fortified ones. An army needs enough for at least 1 damage               |
| `capturable`         | `true` for equipment: half of it changes sides when a building falls, scrapyards want it, and hospitals don't treat it        |
| `supply`             | One of **each** of `uses` per `per` units, per round or volley, rounded up per army. `uses: []` for none                      |
| `flanker`            | Half its fire goes straight to the rear. It also catches and covers retreats                                                  |
| `aimsAtArmour`       | Fires at armour only, while there is any                                                                                      |
| `dugInAttackPercent` | Extra damage when dug in                                                                                                      |
| `range`              | Can bombard from this many tiles. Give it `uses: ['shells']` and `line: 'rear'`, or it is as good as a gun that needs nothing |
| `appearsAs`          | Another unit that everybody else sees instead, until they fight it. Such decoys carry no plunder and can't be recovered       |
| `drawsFire`          | Multiplies its share of enemy fire                                                                                            |

Units need a [recipe](#recipes) at a building with a `garrison`, or within 6 tiles of one. Compare new ones with others of equal cost:
`pnpm battle:sim "new_unit=1" "infantry=1" --budget 10000`.

## Recipes

```ts
{
  id: 'eggs', name: 'Eggs', madeAt: ['chicken_farm'],
  inputs: { '#animal_feed': 10 }, outputs: { eggs: 20 },
  durationMinutes: 60, requiresResearch: null,
}
```

| Field              | Meaning                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `madeAt`           | Every building type that can make it. This is **all** it takes for a building to make things: no field in the building |
| `inputs`           | Resources, items, coins and tags, not units. For a quantity of one                                                     |
| `outputs`          | Resources, items or units, not tags. Several are possible                                                              |
| `durationMinutes`  | For a quantity of one. A batch of 10 takes ten times as long                                                           |
| `requiresResearch` | A research id, or `null`                                                                                               |

Two recipes for the same output are fine: fuel can be made in two ways. Whether the building works in batches or continuously is its `recipeMode`.

## Research

| Field                   | Meaning                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `points`                | At 10 an hour for each university                                                      |
| `cost`                  | Paid when ordered. Resources, items and coins                                          |
| `prerequisites`         | Ids, or `[]`. Circles are refused                                                      |
| `productionBonus`       | `{ resources, percent }`, or `null`. For the extraction of these resources, everywhere |
| `armySpeedPercent`      | Faster armies                                                                          |
| `convoySpeedPercent`    | Faster convoys                                                                         |
| `convoyLimit`           | More convoys at once                                                                   |
| `defenceBonusPercent`   | Added to the defence bonus of capitals                                                 |
| `supplyCapacityPercent` | Armies carry more                                                                      |
| `rangeBonus`            | Tiles of range for artillery                                                           |
| `digInMinutes`          | Armies are dug in after this time instead of the usual one                             |
| `recoveryPercent`       | Added to the share that hospitals save                                                 |

One project can have several effects, and bonuses of several projects add up (the shortest `digInMinutes` counts).

**What research unlocks is written in the other thing**: `requiresResearch` of a building or recipe. To lock a building behind a project, add that
field to the building. The interface lists on the project what it unlocks.

## Names and trophies

- **Trophies:** `{ id, name, description }`. Which kind a battle gives is chosen by chance. At least one must exist.
- **Army tiers:** from small to large, the first with `minSize: 1`. An army has the last tier that it reaches. `name` is a single word. `patterns` use
  `{tier}`, `{ordinal}` (up to `highestOrdinal`) and the word lists of `ARMY_NAMES`. The map draws the sprite `army_<id>`.
- **Battle names:** `patterns` with placeholders and lists of `words` for them. An unknown placeholder is an error.

## Pictures

Ids are mapped to frames of a sprite sheet in
[manifest.json](../../apps/client/public/assets/manifest.json). Something without a frame still works, with a stand-in picture. Terrain and
buildings are 32×32 pixels, icons 16×16. Add your picture at the end of the sheet, and the id with its number to `frames`.
