# `GAME_CONFIG`: the world-wide rules

The values are in [game-config.ts](../../apps/shared/src/definitions/game-config.ts), their schema in
[schemas/definitions.ts](../../apps/shared/src/schemas/definitions.ts). **Game** time follows the speed of the world, **real** time
does not. Percentages are written as 25, shares as 0.25.

After a change: restart the server and rebuild the client, since both calculate with these numbers.

## Start and stores

| Field                           | Value                                           | Meaning, and what changing it does                                                                                                                          |
| ------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startingGrant`                 | wood 500, iron 200, copper 100, gold 50, oil 10 | Given once when a player first enters. Resources only, not items or coins                                                                                   |
| `mainInventoryLimit`            | 20,000                                          | Of each item in the main inventory. Keep it above the dearest single cost (the fulfilment centre takes 20,000 iron), or it can only be paid from warehouses |
| `autoCollectionIntervalMinutes` | 60 game                                         | How often collection, recycling, upkeep and feeding run. Rates "per hour" of recycling, upkeep and food are per **run**, so change those as well            |
| `offlineCollectionHours`        | 12 real                                         | How long collection goes on for a player who left                                                                                                           |
| `storeLinkRange`                | 10 tiles                                        | How far a building may be from a store it is linked to                                                                                                      |
| `unitTransferRange`             | 6 tiles                                         | How far units move by hand, from a factory to a garrison                                                                                                    |
| `maxJobQuantity`                | 100                                             | Largest batch                                                                                                                                               |
| `research.queueLength`          | 2                                               | Projects waiting behind the one in progress                                                                                                                 |

## Construction, repair and people

| Field                                         | Value     | Meaning                                                                                                  |
| --------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------- |
| `construction.baseBuilders`                   | 5         | Projects at once without builders' huts                                                                  |
| `construction.repairMinutes`                  | 20 game   | Every repair takes this long                                                                             |
| `repairCostPercent`                           | 80        | Cost of repairing everything, as a share of building it. Above 100, rebuilding is cheaper than repairing |
| `salvage.refundPercent`, `salvage.yields`     | 25, scrap | What taking down returns. A building can override either ([buildings.md](buildings.md#construction))     |
| `population.eats`                             | `#food`   | A tag or one asset                                                                                       |
| `population.growthPerHour`, `.declinePerHour` | 10, 10    | People per house and hour, fed and unfed                                                                 |
| `population.peoplePerFood`                    | 10        | People that one unit feeds for an hour. Higher makes food matter less                                    |

## Armies and battles

| Field                             | Value            | Meaning                                                                                                           |
| --------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------- |
| `army.baseSpeed`                  | 8 tiles/h        | At mobility 1                                                                                                     |
| `army.sizeCoefficient`            | 0.05             | Speed is divided by `1 + this × ln(1 + units)`. 0 makes size irrelevant                                           |
| `army.movement`                   | `foot`           | Movement class: terrain that lists it in `blocks` stops all armies                                                |
| `army.interactionRange`           | 1 tile           | For exchanging units, loading at a garrison, and escorts                                                          |
| `army.maxPerPlayer`               | 20               |                                                                                                                   |
| `battle.engagementRadius`         | 2 tiles          | Armies closer than this fight. Also how close an attacker freezes a bank                                          |
| `battle.roundMinutes`             | 5 game           | Shorter means faster battles and more use of supplies per hour                                                    |
| `battle.damageRate`               | 0.1              | Share of the attack that lands each round. The main dial for how long battles last                                |
| `battle.defenceScale`             | 10               | A unit with this defence takes half damage: `10 / (10 + defence)`                                                 |
| `battle.screen`                   | 2, 0.8           | Front health needed per rear health for a full screen, and how much of the fire it then absorbs                   |
| `battle.flankShare`               | 0.5              | Share of a flanker's fire that goes past the screen                                                               |
| `battle.minimumDamage`            | 0.5              | Cover, digging in and stances can't reduce damage below this share                                                |
| `battle.dugIn`                    | 60 game min, 25% | How long to stand, and how much less damage follows                                                               |
| `battle.stances.assault`, `.hold` | ±25%             | Damage dealt and taken. `dugInBreak`: share of enemy digging that assault cancels. `retreatLossFactor`: on _hold_ |
| `battle.coverRange`               | 1 tile           | How near a building with `cover` an army must stand                                                               |
| `battle.woundHealMinutes`         | 360 game         | Time for all wounds to heal                                                                                       |
| `battle.retreatLossPercent`       | 5                | Units lost on leaving a battle                                                                                    |
| `battle.flankedRetreat`           | 5%, 5, 0.5       | Extra loss if the enemy has a flanker per 5 units; factor if you have as many flankers                            |
| `battle.truceMinutes`             | 30 game          | Safety after a retreat                                                                                            |
| `battle.trophyMinimumForce`       | 5                | Units on each side needed for a trophy. Stops players from farming trophies with single soldiers                  |
| `battle.luck`                     | 1, 0.5           | `max`: 0 makes battles predictable. `vanishesAt`: strength ratio at which luck no longer plays a part             |

## Sieges and supplies

| Field                                           | Value        | Meaning                                                                                   |
| ----------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------- |
| `siege.range`                                   | 1 tile       | Where an army stands to attack a building                                                 |
| `siege.strikeMinutes`, `.damageRate`            | 5 game, 0.25 | Damage per strike: `floor(siege power × rate)`                                            |
| `siege.fortifiedSiegePower`, `.fortifiedDamage` | 5, 0.25      | Units with less siege power than the first do only this share against fortified buildings |
| `siege.lootPercent`                             | 50           | Of goods and vehicles in a destroyed building                                             |
| `siege.bombardMinutes`                          | 10 game      | Between volleys                                                                           |
| `supply.rounds`                                 | 24           | Rounds an army carries supplies for                                                       |
| `supply.withoutAmmunition`, `.withoutFuel`      | 0.4, 0.5     | Share of the damage still dealt without. 1 makes them irrelevant                          |
| `supply.speedWithoutFuel`                       | 0.5          |                                                                                           |
| `supply.capturedShare`                          | 0.5          | Of a destroyed army's supplies, for the winner                                            |

## Convoys

| Field                        | Value             | Meaning                                                                |
| ---------------------------- | ----------------- | ---------------------------------------------------------------------- |
| `convoy.speed`               | 6 tiles/h         | Infantry goes 8 alone, so it can just catch one                        |
| `convoy.movement`            | `wheeled`         | Movement class, like that of armies                                    |
| `convoy.maxPerPlayer`        | 10                | On the road or on a schedule                                           |
| `convoy.raidRange`           | 1 tile            |                                                                        |
| `convoy.plunderPerUnit`      | 20                | Goods a unit takes. With high numbers, small bands empty large convoys |
| `convoy.raidPauseMinutes`    | 30 game           | Safety after a raid, for the convoy and the plunder                    |
| `convoy.strandedWaitMinutes` | 360 game          | Waiting time where there is no way on                                  |
| `convoy.scheduleMinCapacity` | 100,000           | Smallest store that schedules can use                                  |
| `convoy.scheduleMinutes`     | 60 to 43,200 game | Shortest and longest interval                                          |

## Trade, money and market

| Field                                     | Value           | Meaning                                                                                                                                |
| ----------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `trade.maxOpenOffers`                     | 20              | Per player, without those of trade orders                                                                                              |
| `trade.defaultHours`, `.maxHours`         | 24, 168 real    | How long an offer stands                                                                                                               |
| `trade.orderHours`                        | 168 real        | How long an offer posted by a trade order stands                                                                                       |
| `money.currency`, `.name`                 | `coins`, Coins  | Id and name of the money. Don't change the id of a world in use                                                                        |
| `money.defaultLimit`                      | 250,000         | Of a player's own account                                                                                                              |
| `money.raidPercent`                       | 50              | Of a bank's money that its destroyer carries off in all                                                                                |
| `market.priceFloor`                       | 0.1             | Selling never takes a price below this share                                                                                           |
| `market.stepMinutes`                      | 5 real          | Must divide 60                                                                                                                         |
| `market.maxStepPercent`                   | 0.8             | Largest move per step. **Must stay below every spread**, or buying and selling in turn makes money. The server refuses to start if not |
| `market.pressureHalfLifeHours`            | 12 real         | How fast the effect of players' orders fades. Lower makes the market absorb more, so it creates more money                             |
| `market.targetHalfLifeHours`              | 24 real         | How fast a price goes to a target of the admin                                                                                         |
| `market.trend`                            | 12 real h, 0.06 | How long random trends last, and how strong they are                                                                                   |
| `market.merchants.stockShare`             | 0.5             | Stock that merchants fill up to, as a share of `depth`                                                                                 |
| `market.merchants.percentPerHour`         | 3               | Of that level, per real hour                                                                                                           |
| `serverTariffPercent`, `marketTaxPercent` | 0, 0.5          | Defaults of the [world settings](server.md#world-settings-put-apiadminsettings)                                                        |
