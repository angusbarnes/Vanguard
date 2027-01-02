# Architecture

How the software fits together. Read this page first; it gives you the model that the others fill in.

| Document                             | Read it for                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| This page                            | The model in one picture, what each part of the code does, the rules everybody follows         |
| [world-process.md](world-process.md) | The life of the server, the queue, turns, timers, crashes. **Read before changing the server** |
| [clock.md](clock.md)                 | Game time and real time, and how to add a timer                                                |
| [data.md](data.md)                   | Who is responsible for what: memory or database. Tables, the ledger, migrations                |
| [simulation.md](simulation.md)       | The engine: armies, battles and convoys as events; routes; land; determinism                   |
| [realtime.md](realtime.md)           | What clients are told, by area, and what a player may know                                     |
| [client.md](client.md)               | React, Phaser and the bridge between them; principles of the interface                         |
| [operations.md](operations.md)       | Tests, checks, performance, deployment                                                         |

## The model

> **One process holds the whole world in memory and changes it one turn at a time. Time is a calculation, not a loop. The database is
> where the world is kept safe, not where it is worked out.**

```
 Browser                                 Server (exactly one per world)                         PostgreSQL
┌───────────────────┐   HTTP commands   ┌──────────────────────────────────────────┐
│ React: interface  │ ────────────────► │ routes ─► queue: one turn at a time      │
│   ▲               │                   │              │                           │
│   │ bridge.ts     │                   │              ▼                           │
│   ▼               │                   │   1 finish overdue timers                │   at the end
│ Phaser: the map   │                   │   2 run the command on the world         │   of the turn
│                   │                   │     in memory, with rules from           │  ┌───────────┐
│ same rules and    │                   │     the game engine                      │─►│ all rows  │
│ definitions, for  │ ◄──────────────── │   3 save ─► 4 tell players               │  │ + history │
│ previews          │   Socket.IO       │                                          │  └───────────┘
└───────────────────┘   events          │ every 2 s: a turn for each due timer     │
                                        └──────────────────────────────────────────┘
```

Four ideas carry the rest:

1. **One at a time.** Commands, timers, market steps and reading all wait in one queue. So there are no row locks, and no code has to ask
   "what if somebody else changes this meanwhile?" ([world-process.md](world-process.md))
2. **Nothing ticks.** A mine has no loop that adds iron. It has a rate and the moment it last paid, and the amount is calculated when somebody
   looks. An army has a path and a departure time. The server only wakes for moments at which something **happens**. So an empty hour costs
   nothing, and a server that was off for a day catches up exactly. ([clock.md](clock.md), [simulation.md](simulation.md))
3. **The world is in memory; the database is its record.** A turn changes rows in memory, and saves them together in one transaction at its end.
   ([data.md](data.md))
4. **Rules are pure, and data decides.** The engine knows no database, no network and no wall clock. Buildings, units and the rest are data.
   ([configuration](../configuration/README.md))

## The code

| Package                | Role                                                                 | May import              |
| ---------------------- | -------------------------------------------------------------------- | ----------------------- |
| `apps/shared`          | Definitions, their schemas, API contracts (Zod), event types         | nothing of ours         |
| `packages/game-engine` | Every rule, as pure functions: same input, same output               | `shared`                |
| `packages/db`          | Tables (Drizzle), migrations, connection, the lock                   | (types of `shared`)     |
| `apps/server`          | Turns, memory, timers, routes: applies the rules to the world        | all of the above        |
| `apps/client`          | Interface and map. Uses the engine for previews, never for decisions | `shared`, `game-engine` |

ESLint refuses an import of React, Phaser, Fastify or the database in the engine, and `Date.now()` in rules.

### The engine, `packages/game-engine/src`

| Folder                        | What is in it                                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `definitions`                 | Checks all definitions and makes the **registry**, in which everything is looked up by id                                                           |
| `clock`                       | Converts between real and game time                                                                                                                 |
| `world`                       | Map, generator, land, search for ways, seeded random numbers                                                                                        |
| `buildings`                   | Where and when one can build, costs, damage, auras, salvage                                                                                         |
| `economy`                     | Production, collection, storage, needs and tags, recipes, people, upkeep, money, market prices                                                      |
| `military`                    | `simulation.ts` is the heart: what happens next and what follows. Around it: `combat` (rounds), `convoys`, `fire`, `supply`, `movement`, `recovery` |
| `research`, `trade`, `assets` | Progress and effects; rules of offers and orders; journal entries                                                                                   |

### The server, `apps/server/src`

| Folder                                                                       | What is in it                                                                                                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `bootstrap`                                                                  | Entry points: `server.ts`, seeding, import, checks                                                                                           |
| `app.ts`, `context.ts`                                                       | Puts the server together; the context that is passed to everything                                                                           |
| `world`                                                                      | **The core:** `queue.ts` (turns), `commands.ts` (commands), `memory.ts`, `tables.ts`, `rows.ts`, `saving.ts` (the world in memory), settings |
| `scheduler`                                                                  | `timers.ts` (what is due), `processor.ts` (does it), `handlers.ts` (how), `desk.ts` (failures)                                               |
| `battles`                                                                    | `military.ts`: the bridge between the simulation and the rows. Sieges, trophies                                                              |
| `buildings`                                                                  | Construction, production, collection, jobs, people, upkeep, damage, removal                                                                  |
| `logistics`                                                                  | Stores, links, convoys, schedules, and who pays from where (`sources.ts`, `space.ts`, `loot.ts`)                                             |
| `assets`, `bank`                                                             | The ledger and balances; accounts for money                                                                                                  |
| `market`, `trade`, `research`, `armies`                                      | The features of these names                                                                                                                  |
| `territory`, `routing`, `visibility`, `intelligence`                         | Land; ways; what each client is told; what a player finds out about others                                                                   |
| `realtime`                                                                   | Sockets, and events that wait for the end of the turn                                                                                        |
| `authentication`, `administration`, `preferences`, `clock`, `workers`, `api` | Accounts and sessions; admin routes; settings of players; the clock; periodic tasks; errors                                                  |

### Everything else

`tools/` has the commands for maps, art, simulated battles, replay and reset. `tests/integration/` tests the server against a real database; unit tests
are beside the code. `maps/` has the map files.

## A command from start to end

A player orders a mine:

1. The client checks the placement with the **same engine** and shows what it found. This is only a preview.
2. `POST /api/buildings`. The route finds the player by their session cookie and checks the body with the Zod schema from `shared`.
3. `runInWorld` waits for its turn, and then does everything that was due until now.
4. The command reads buildings and balances from **memory**, asks the engine whether it is allowed, and if not throws an `AppError` with a code. Then
   nothing has happened.
5. `payForOrder` decides which stores pay, `postTransaction` moves the goods, and `addRow` adds the building. `publishChange` notes whom it concerns.
6. The turn saves all changed rows in one transaction. **Only then** are players told.
7. Nobody schedules the end of the work. The building has a `constructionCompletesAt`, and that is the timer.

## Rules for all code

- **The server decides.** The client may calculate anything to show it, and nothing counts until the server has done it.
- **Change the world in a turn:** `runInWorld` for commands, `inTurn` for other changes, `readWorld` for reading. Never one inside another.
- **Move assets with `postTransaction`**, never by setting a balance.
- **No wall clock in rules.** Time is an argument.
- **Publish what you change**: `publishChange`, `publishBattle`, or the map of others stays as it was.
- **Put differences in data.** If you write `if (type === 'bunker')`, add a field to the definition instead.
- **Use the function that decides.** Who owns land is `loadLand`, who pays is `payForOrder` or `suppliesFor`, where there is room is
  `loadMainRoom` and `requireRoom`. Two places that decide the same thing will differ one day.

## Why it is like this

| Decision                                  | Reason                                                                                                                                         | Price                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| One process, one queue                    | Rules touch many things at once (a battle: armies, stores, buildings, trophies). Row locks for that were complicated and a source of deadlocks | One core per world. Enough for far more than 16 players                  |
| World in memory                           | Most of the time went into reading the same rows again                                                                                         | Only one server, and no edits in the database while it runs              |
| Timers derived from the world             | Stored timers could be lost, left over, or disagree with what they were about                                                                  | Every look at what is due goes through the world. Cheap in memory        |
| Events instead of ticks                   | Exact results at any speed of the clock, and after any pause                                                                                   | Moments have to be predicted, which makes the simulation harder to write |
| Journal for money, daily totals for goods | Every coin can be accounted for. A line for each hourly collection would fill the database                                                     | For goods, details older than 30 days are gone                           |
| Modular monolith                          | One deployment, and calls instead of messages                                                                                                  | Discipline at the borders between modules                                |
