# Notes for planning Milestone 4

Status: **working notes, not a plan** (2026-12-26, after Milestone 3). Nothing here is decided or built.
The proposal is now in [milestone-4-plan.md](milestone-4-plan.md), and it replaces sections 2 to 4 below. Open items from section 1 have moved to the [long-term register](backlog.md).

Milestone 4 is research and manufacturing: universities, research, factories, recipes, production jobs, barracks and outposts. Its acceptance criterion is "Players can unlock basic technologies, manufacture assets and recruit military units" (spec 26). Relevant spec sections: 7.2, 11, 12.1, 12.2, 18.5, 18.7, 20.8.

- [1. Loose ends from Milestone 3](#1-loose-ends-from-milestone-3)
- [2. Where the current code will need to change](#2-where-the-current-code-will-need-to-change)
- [3. Traps to plan for](#3-traps-to-plan-for)
- [4. Questions for the owner](#4-questions-for-the-owner)
- [5. Points for the direction review](#5-points-for-the-direction-review)

## 1. Loose ends from Milestone 3

| Item                                       | State                                                                                                                          | When                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Test data in the dev world                 | Buildings from `admin` and `Tester_One`; game clock about 7 hours ahead of real time                                           | Reset whenever convenient ([how](developer-guide.md#58-resetting-the-database)) |
| Player who spends everything has no income | Needs an admin top-up. A small trickle from the capital would fix it                                                           | Balance pass, or a cheap addition to M4                                         |
| Fair starting positions                    | First come, first served. No guarantee of deposits for 16 players                                                              | Balance pass                                                                    |
| Territory claims                           | In the spec's API and definition of done (28), but in no milestone. Not built                                                  | Suggested: M7                                                                   |
| Building art                               | Generated placeholders                                                                                                         | When the owner supplies art                                                     |
| Passwords stored as plain text             | Deliberate for development. Set `PASSWORD_SCHEME=scrypt`                                                                       | Before any public deployment                                                    |
| Clock changes are only logged              | No audit table                                                                                                                 | M9                                                                              |
| Processed events are never deleted         | `scheduled_events` grows by 24 rows per game day, plus one per building                                                        | A clean-up task, before alpha                                                   |
| Ledger growth                              | Hourly collection writes 4 journal entries per building. 16 players with 10 buildings each make about 15,000 rows per game day | Watch it. Fine for the MVP; it scales with game speed                           |
| Building health                            | Stored but unused                                                                                                              | M7                                                                              |

The full list of open design questions is in [spec 30.1](specification.md#301-open-questions).

## 2. Where the current code will need to change

Milestone 3 only has buildings that extract a deposit. These places assume that:

| Place                                              | Assumption today                                                       | Needed for M4                                                                          |
| -------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `buildingDefinitionSchema` (`apps/shared`)         | Capabilities are `production` and `effects`                            | Fields for research, manufacturing and garrison capability                             |
| `checkBuilding` (`packages/game-engine`, registry) | A producing building must work a deposit                               | Universities produce without one. Also validate recipes, units and research references |
| `productionProfile`                                | Returns `null` without a deposit. Has an unused `efficiency` parameter | `efficiency` is the hook for research bonuses                                          |
| `listAssetDefinitions`                             | Assets are resources and buildings                                     | Add units and manufactured items                                                       |
| `isCollectable` (`buildings/collection.ts`)        | Only buildings with `production` are collected                         | Decide whether factory output is collected, and make sure garrisoned units never are   |
| `toOwnedBuilding`                                  | Reports only the produced resource, not the building's whole inventory | Factories hold several assets; barracks hold units                                     |
| `adjustPlayerAssets`                               | Admin adjustments accept resources only                                | Accept every fungible asset                                                            |
| `TransactionType`, `ScheduledEventType`            | Closed unions                                                          | New types for manufacturing, recruitment and research                                  |
| `BuildMenu` (client)                               | One flat list of building types                                        | Seven types will need grouping, and locked entries                                     |
| `RESOURCE_IDS` (client)                            | The top bar and Economy panel show resources only                      | Somewhere to show units and items                                                      |

Things that should carry over unchanged: the ledger, the scheduler, building inventories, placement rules, construction, realtime publishing and the definition registry.

The spec lists `research_definitions` and `production_recipes` as **tables** (18.7). Every other definition lives in code, so recommend the same here, with tables only for state: `player_research` and `production_jobs`.

## 3. Traps to plan for

1. **Changing a production rate must settle production first.** Production is calculated from elapsed time at the _current_ rate. If research raises the rate, everything produced since the last collection would be recalculated at the new rate. When research completes, the affected buildings must first be brought up to date at the old rate, in the same transaction.
2. **A finished job must count before the worker reaches it.** The worker can lag by about 2 real seconds, which is 2 game _hours_ at 3600×. Buildings handle this through `statusAt`. Jobs and research need the same treatment, or a player could see a finished job as running, or collect at the wrong rate.
3. **Events must use their due time, not the current time.** That includes chains: a queue of jobs must start each job at the moment the previous one was due.
4. **One job at a time.** Starting a job must lock the building row, so two simultaneous requests cannot both start one.
5. **Inputs are consumed when the job starts** (spec 11.2), as one ledger transaction. The natural counterpart is a new SYSTEM account, `manufacturing`. `createSystemAccounts` runs at every start-up, so existing worlds get it automatically.
6. **Lost or sold buildings.** Decide what happens to a running job. Nothing can be destroyed or traded yet, but the rule affects the table design.

## 4. Questions for the owner

| #   | Question                                                                                                                                 | Suggested answer                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | How does research progress? The spec mentions both research **points** generated by universities (11.1) and a fixed **duration** (18.7). | Points only. Each university adds points per hour to the chosen project, so more universities research faster. |
| 2   | Can a player research several projects at once?                                                                                          | One at a time.                                                                                                 |
| 3   | Do factories take inputs from the player's central inventory, or their own?                                                              | Central. Consistent with construction, and there is no logistics system yet.                                   |
| 4   | How do manufactured tanks get from a factory to a barracks? The spec requires a transfer (11.2) but not a cost or duration.              | An instant transfer at first.                                                                                  |
| 5   | Can jobs be queued or cancelled?                                                                                                         | One job plus a short queue; no cancelling at first.                                                            |
| 6   | Which units are recruited, and which manufactured?                                                                                       | Infantry and cavalry recruited at barracks; tanks manufactured.                                                |
| 7   | Is a cap on garrison size needed?                                                                                                        | No cap for now.                                                                                                |
| 8   | Does the Bank belong here? It is in the building catalogue (7.2) but in no milestone.                                                    | No. Build it with trading in M8.                                                                               |

## 5. Points for the direction review

**What Milestones 1 to 3 show.** The risky technical foundations work together: a persistent world, a game clock that can run fast, exact asset accounting, timed events that survive downtime, and live updates between players. The remaining milestones mostly add rules on top of these.

**What is still unproven:**

- **Whether it is fun.** There is a full build-and-collect loop, but no meaningful choice in it yet beyond where to build. Research and manufacturing should add the first real trade-offs. A short playtest with 2 or 3 people after Milestone 4 would say more than any further planning.
- **The hardest part is still ahead.** Movement, encounters and battles (M5 and M6) are the most complex rules and the core of the game. Consider a rough prototype of battle resolution in `packages/game-engine` early. It needs no database or interface.
- **Pace.** At normal speed a mine takes 2 hours and a capital 6. Whether that suits the intended audience is a design choice, and cheap to test with `INITIAL_GAME_SPEED`.
- **Load.** Only a few simultaneous users have been tried. The design should be comfortable at 16 players, but that has not been measured.
- **Deployment.** The project has only ever run on one development machine. There are no production containers, backups or continuous integration yet.
