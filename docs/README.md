# Documentation

Read only what your task needs. Each document stands by itself and links to its neighbours.

## Where to look

| I want to…                                               | Read                                                                                         |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| know the game, or play it well                           | [gameplay/](gameplay/README.md)                                                              |
| understand how the server works, before I change it      | [architecture/](architecture/README.md), then [world-process](architecture/world-process.md) |
| add or change a building, unit, good, recipe or research | [configuration/modding.md](configuration/modding.md), with the reference beside it           |
| know what a field or setting does                        | [configuration/](configuration/README.md)                                                    |
| run or control a server                                  | [configuration/server.md](configuration/server.md)                                           |
| understand prices, or control the economy                | [economy.md](economy.md)                                                                     |
| know who pays, from where, and where things end up       | [economy.md, Payment and reception](economy.md#payment-and-reception)                        |
| see what is undecided or postponed                       | [backlog.md](backlog.md)                                                                     |

## All documents

| Document                                                | About                                                                |
| ------------------------------------------------------- | -------------------------------------------------------------------- |
| **Gameplay**                                            | **What the rules are, from the view of a player**                    |
| [gameplay/README.md](gameplay/README.md)                | The game in short, the two clocks, the opening, being away           |
| [buildings-and-land.md](gameplay/buildings-and-land.md) | Placement, borders, builders, damage, demolition                     |
| [production.md](gameplay/production.md)                 | Extraction, collection, factories, people, research, abilities       |
| [logistics.md](gameplay/logistics.md)                   | Stores, links, convoys, schedules, raids                             |
| [military.md](gameplay/military.md)                     | Units, supplies, battles, sieges                                     |
| [trade-and-money.md](gameplay/trade-and-money.md)       | Banks, market, trading                                               |
| **Configuration**                                       | **What can be set, and where**                                       |
| [server.md](configuration/server.md)                    | Environment, commands, admin controls, maps                          |
| [game-config.md](configuration/game-config.md)          | World-wide rules                                                     |
| [definitions.md](configuration/definitions.md)          | Terrain, tags, resources, items, units, recipes, research            |
| [buildings.md](configuration/buildings.md)              | Every field of a building                                            |
| [modding.md](configuration/modding.md)                  | Worked examples                                                      |
| **Architecture**                                        | **How the software works**                                           |
| [architecture/README.md](architecture/README.md)        | The model, the code, the rules, the reasons                          |
| [world-process.md](architecture/world-process.md)       | Life cycle, queue, turns, memory, timers                             |
| [clock.md](architecture/clock.md)                       | Game time and real time                                              |
| [data.md](architecture/data.md)                         | Server and database, ledger, migrations                              |
| [simulation.md](architecture/simulation.md)             | Armies, battles, convoys, ways, land                                 |
| [realtime.md](architecture/realtime.md)                 | Live events, and who may know what                                   |
| [client.md](architecture/client.md)                     | React, Phaser, interface                                             |
| [operations.md](architecture/operations.md)             | Tests, checks, performance, deployment                               |
| **Economy**                                             |                                                                      |
| [economy.md](economy.md)                                | Prices, admin levers, payment and reception                          |
| **Plans and records**                                   |                                                                      |
| [backlog.md](backlog.md)                                | The register of everything postponed or undecided. Kept up to date   |
| [architecture-review.md](architecture-review.md)        | The transition plan. Stage 7 is next. Its findings are of 2027-01-01 |
| `*-plan.md` in this folder, and [archive/](archive)     | Finished plans, and the old specification. **Not kept up to date**   |

## Keeping it right

- **Change the document in the same commit as the rule it describes.** One fact has one home: link to it, and don't repeat it.
- **Say what is and why**, not what was. Git has the history. A decision with a reason worth keeping goes beside the rule, or in the
  [table of decisions](architecture/README.md#why-it-is-like-this).
- **The code wins.** If a document disagrees with the code, one of the two is a bug. Find out which.
- **Numbers live in the definitions.** Documents name them where a reader needs a feeling for size. After a change of balance, look at the gameplay documents and
  [game-config.md](configuration/game-config.md).

| You changed…                                        | Update                                                        |
| --------------------------------------------------- | ------------------------------------------------------------- |
| A rule that players notice                          | The matching page in `gameplay/`                              |
| A field of a definition, or `GAME_CONFIG`           | `configuration/`, and an example if it opens up something new |
| Who pays, where goods go, prices, admin controls    | `economy.md`                                                  |
| Turns, timers, memory, events, tables, folders      | `architecture/`                                               |
| A setting, a command, an admin route                | `configuration/server.md`                                     |
| Something left for later, or decided without review | `backlog.md`                                                  |

## Old section numbers

Many comments in the code say things like "(spec 8.13)". They refer to the [old specification](archive/specification.md), which is no longer updated. This table says where the
subject is now. In new comments, name the document instead: "(docs/economy.md)". Replace an old number when you change the code around it.

| Old section          | Subject                                                | Now in                                                                                                         |
| -------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| 1, 2                 | Overview, scope                                        | [gameplay/README.md](gameplay/README.md)                                                                       |
| 3, 4.1, 4.2          | Stack, modules                                         | [architecture/README.md](architecture/README.md)                                                               |
| 4.3, 4.4             | One process, world in memory                           | [world-process.md](architecture/world-process.md), [data.md](architecture/data.md)                             |
| 4.5                  | What a player may know                                 | [realtime.md](architecture/realtime.md#what-a-player-may-know)                                                 |
| 5                    | Clocks                                                 | [clock.md](architecture/clock.md)                                                                              |
| 6.1 to 6.3, 6.6      | Terrain, resources, map files                          | [definitions.md](configuration/definitions.md), [server.md](configuration/server.md#maps)                      |
| 6.4, 6.5             | Land, placement                                        | [buildings-and-land.md](gameplay/buildings-and-land.md)                                                        |
| 6.7                  | Map in chunks                                          | [realtime.md](architecture/realtime.md#the-map-by-area)                                                        |
| 7.1 to 7.4, 7.7, 7.8 | Buildings, builders, limits, removal                   | [buildings-and-land.md](gameplay/buildings-and-land.md), [buildings.md](configuration/buildings.md)            |
| 7.5, 7.6             | People, auras, upkeep                                  | [production.md](gameplay/production.md), [buildings.md](configuration/buildings.md)                            |
| 8.1 to 8.7           | Production, collection, income, crops                  | [production.md](gameplay/production.md)                                                                        |
| 8.8                  | Where goods for orders come from                       | [economy.md](economy.md#payment-and-reception)                                                                 |
| 8.9 to 8.16          | Stores, convoys, tolls, museum, keep, links, schedules | [logistics.md](gameplay/logistics.md), [economy.md](economy.md#receiving-goods)                                |
| 9.1 to 9.7           | Assets, ledger, tags                                   | [data.md](architecture/data.md#assets-and-the-ledger), [definitions.md](configuration/definitions.md#tags)     |
| 9.8, 9.9             | Accounts, server account                               | [economy.md](economy.md#payment-and-reception)                                                                 |
| 10.1 to 10.5, 10.7   | Trade, trade orders                                    | [trade-and-money.md](gameplay/trade-and-money.md), [economy.md](economy.md#trade-between-players-step-by-step) |
| 10.6                 | Market                                                 | [economy.md](economy.md#the-market)                                                                            |
| 11                   | Research, manufacturing                                | [production.md](gameplay/production.md)                                                                        |
| 12 to 16             | Armies, battles, sieges                                | [military.md](gameplay/military.md), [simulation.md](architecture/simulation.md)                               |
| 12.7                 | Sight and decoys                                       | [realtime.md](architecture/realtime.md#what-a-player-may-know)                                                 |
| 12.8                 | Ways over land                                         | [simulation.md](architecture/simulation.md#ways-over-land)                                                     |
| 17                   | Interface, art                                         | [client.md](architecture/client.md)                                                                            |
| 18                   | Tables, performance (18.16)                            | [data.md](architecture/data.md), [operations.md](architecture/operations.md#performance)                       |
| 19                   | Timers, periodic tasks                                 | [world-process.md](architecture/world-process.md#timers-nothing-is-scheduled)                                  |
| 20                   | API                                                    | `routes.ts` in each server folder, contracts in `apps/shared/src/schemas`                                      |
| 21                   | Live events                                            | [realtime.md](architecture/realtime.md)                                                                        |
| 22                   | Administration                                         | [server.md](configuration/server.md), [economy.md](economy.md#what-an-admin-can-do)                            |
| 23 to 25             | Integrity, tests, deployment                           | [operations.md](architecture/operations.md), [data.md](architecture/data.md)                                   |
| 26 to 29             | Roadmap, future, guidance                              | [backlog.md](backlog.md)                                                                                       |
| 30, 30.1             | Edit log, open questions                               | Git history; [backlog.md](backlog.md#5-undecided-rules)                                                        |
