# Building definitions, field by field

A building is a list of abilities. None of them is tied to a type: **any building can have any combination**, so a bunker that grows potatoes and
speeds up convoys is a matter of three fields. Read [the ground rules](definitions.md#ground-rules) first. Worked examples are in
[modding.md](modding.md).

The smallest building that is valid:

```ts
{
  id: 'statue',
  name: 'Statue',
  description: 'Looks good.',
  placement: { terrain: ['grassland'], deposit: null },
  construction: { cost: { iron: 50 }, durationMinutes: 30, freeFirst: false },
  production: null,
  effects: null,
  health: 50,
}
```

## Find the field

| I want a building that…                       | Field                                         |
| --------------------------------------------- | --------------------------------------------- |
| extracts from a deposit                       | `placement.deposit` with `production`         |
| grows things, with a choice of crops          | `production` without a deposit                |
| makes things from other things                | nothing here: name it in a recipe's `madeAt`  |
| pays an income                                | `incomePerDay`, or `exhibits`                 |
| stores, collects or supplies goods            | `storage`                                     |
| helps other buildings                         | `auras`                                       |
| costs something to run                        | `upkeep`                                      |
| holds land                                    | `territory`                                   |
| supports armies and opens the main inventory  | `effects`                                     |
| houses units, and sends them out              | `garrison`                                    |
| protects armies beside it, or shoots          | `cover`, `guns`, `fortified`                  |
| lets its owner trade, use the market, or bank | `trading`, `tradeOrders`, `market`, `bank`    |
| gives builders, or houses people              | `housesBuilders`, `peopleRequired`, `housing` |
| profits from others                           | `toll`, `recovers`, `reveals`                 |
| can exist only once                           | `limit`                                       |

## Placement

| Field               | Meaning                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `placement.terrain` | Every terrain it can stand on. At least one                                                                                                                  |
| `placement.deposit` | `null`, or `{ resources, range }`. The player picks an unused deposit of one of these within `range` (0: its own tile, 1: also the eight around it, up to 5) |

## Construction

| Field              | Meaning                                                                                                                                                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cost`             | Resources, items and coins. Also the basis for repairs and for what taking it down returns                                                                                                                              |
| `costMultiplier`   | Each one the player has makes the next this many times dearer. 3: 100, 300, 900. Falls again when one is lost. Repairs always use the base cost                                                                         |
| `durationMinutes`  | Game time, with a builder at work. 0 is instant                                                                                                                                                                         |
| `freeFirst`        | The first that each player ever builds is free and instant                                                                                                                                                              |
| `freeAfterLoss`    | So is the next after an enemy destroyed their last one. For what nobody can play without                                                                                                                                |
| `requiresResearch` | Research that must be complete                                                                                                                                                                                          |
| `requiresBuilding` | A type of which the player must have a finished one                                                                                                                                                                     |
| `salvage`          | Overrides `GAME_CONFIG.salvage` in part: `{ refundPercent: 50 }` or `{ yields: { scrap: { min: 0, max: 50 } } }`. Use it for cheap buildings, since the usual 100 to 1,000 scrap is worth more than a storage hut costs |
| `limit`            | (Beside `construction`.) `{ perPlayer: 1 }`, `{ perWorld: 1 }` or both. Counts from when it is ordered                                                                                                                  |

## Production

`production: null`, or:

```ts
production: {
  baseRatePerHour: { potatoes: 20, wheat: 20, corn: 20 },
  storageHours: 12,
  seasonal: { everyMonths: 3, yields: { sunflowers: 200 } },
}
```

- **With a deposit**, the rate for the resource of that deposit applies. `baseRatePerHour` must name exactly the resources of `deposit`.
- **Without one**, the player chooses one of them as a crop; the first is the default.
- Only resources. Output is stored in the building up to `storageHours` hours at the current rate, and then stops.
- `seasonal`: a harvest on top, every so many calendar months of game time since it was built.

`recipeMode` applies if recipes name the building: `batch` (default: the player orders a quantity), `continuous` (repeats while there are inputs) or `either`.

`incomePerDay: { wood: 10, iron: 10 }` goes to the main inventory by itself, from resources only. It needs no deposit and no collection.

## Storage

```ts
storage: { capacity: 100_000, collects: true, supplies: true, radius: 5 }
```

| Field      | Meaning                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------- |
| `capacity` | Goods in all, each counting 1, trophies too. From 100,000 it can be used by convoy schedules |
| `collects` | Takes what buildings within `radius` produce, each hour. The owner can switch it off         |
| `supplies` | Gives buildings and armies within `radius` what they need. The owner can switch it off       |
| `radius`   | Required if it collects or supplies, and not allowed otherwise                               |
| `lootOnly` | A keep: only takes what its owner looted. Can't be combined with `collects`                  |

`recycles: { perHour: 1000, coinChancePercent: 10 }` destroys what is stored, and needs `storage`. Goods in it pay for nothing. It works
each time collection runs.

## Helping other buildings: `auras` and `upkeep`

```ts
upkeep: { fuel: 2 },
auras: [{ stat: 'work_speed', percent: 50, radius: 4, on: ['#industry'] }],
```

| Field of an aura | Meaning                                                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stat`           | `production`: what buildings extract or grow. `work_speed`: how fast they carry out recipes. `convoy_speed`: convoys, if **both** ends are in reach. Others need code |
| `percent`        | Only positive. +100 makes a recipe take half the time                                                                                                                 |
| `radius`         | Tiles, or `null` for the whole world                                                                                                                                  |
| `on`             | Building ids or `#tags` of buildings. Left out: all of them                                                                                                           |

- Auras work for the owner's buildings only. Of several buildings of the **same** type, the best counts. Different types **add up**, also with research.
- `upkeep` is paid each hour for the hour to come: goods, coins or `#tags`, from [the building's supplies](../economy.md#supplies-of-a-building). Unpaid, these abilities stop until it
  is paid again: auras, toll, recovery and sight. **Nothing else does**: production, recipes, storage and income (`exhibits` too) go on.

## Land and support

| Field                         | Meaning                                                                                |
| ----------------------------- | -------------------------------------------------------------------------------------- |
| `territory.reach`             | 1 to 32, used up by `landCost` of the terrain                                          |
| `territory.independent`       | `true`: holds land by itself. `false`: only while connected to one that does           |
| `effects`                     | **Makes it a capital.** All such buildings of a player open the same main inventory    |
| `effects.inventoryRadius`     | Within it, goods move by hand between the main inventory and stores                    |
| `effects.supportRadius`       | Within it, the owner's armies load supplies from the main inventory, and defend better |
| `effects.defenceBonusPercent` | Damage those armies take is divided by `1 + this / 100`                                |

## Fighting

| Field               | Meaning                                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `health`            | Required. Infantry does 0.25 per unit and strike, a howitzer 7.5                                                                                                                       |
| `fortified`         | Units with little siege power do a quarter                                                                                                                                             |
| `worksWhileDamaged` | Goes on after a hit. Others stop until repaired                                                                                                                                        |
| `cover`             | The owner's armies within 1 tile take this percent less damage. The best counts                                                                                                        |
| `garrison`          | `{ defensiveRadius: 2 }`: units can live there, come out when it is attacked, and with the setting on also attack what comes within the radius. `null` as radius: without that setting |
| `guns`              | `{ range, everyMinutes, attack: { soft, armoured }, shells, needsGarrison }`. Fires at the nearest enemy army. `shells` per volley from the owner's supplies, 0 for none               |

## Trade and money

| Field         | Meaning                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `trading`     | `true`: its owner can trade with players while one is finished and undamaged                                       |
| `tradeOrders` | `{ max: 8, capacity: 5000 }`: standing orders, and room for what they buy. Needs `trading`                         |
| `market`      | `true`: its owner can use the market                                                                               |
| `bank`        | `{ limit: 10_000_000 }`: one more account, which can be raided                                                     |
| `exhibits`    | `{ capacity: 30, incomePerDayEach: { coins: 40 } }`: holds trophies that pay. They are lost to whoever destroys it |

## People and builders

| Field            | Meaning                                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `housing`        | `{ capacity: 50 }`: people live and eat here                                                                                                                                 |
| `housesBuilders` | So many more builders                                                                                                                                                        |
| `peopleRequired` | Housed people needed to order it. For buildings with `housesBuilders`, it also decides how many of them work. **It does not stop any other ability** when people leave later |
| `research`       | `{ pointsPerHour: 10 }`. Universities add up                                                                                                                                 |

## Profiting from others

| Field      | Meaning                                                                                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toll`     | `{ radius: 3, percent: 5 }` of each good of foreign convoys, once per player and convoy. Collected like production                                                                                                                  |
| `recovers` | `{ radius, from, units, percent, gives? }`. `from`: losses of the `owner` or `anyone`. `units`: `soldiers` or `equipment` (what is `capturable`). `gives`: goods for each unit. Left out: the units themselves, so add a `garrison` |
| `reveals`  | `{ radius: 12, what: ['armies', 'garrisons', 'cargo'] }`                                                                                                                                                                            |

## Tags

`tags: ['industry']` makes it a target for auras on `#industry`. Nothing else follows from a tag.
