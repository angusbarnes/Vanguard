> **Archived 2027-01-03. No longer maintained.** The current documentation starts at [docs/README.md](../README.md), which also says where each section went.

# 1. Project overview

## The Vision
Imagine a persistent, multiplayer strategy game where a group of players share a single world and are free to build their own little empires, compete for resources, trade with one another and, inevitably, get into the occasional war.

The world is yours to explore and develop. You can establish mines, lumbermills, factories, universities and cities, each contributing to your growing economy. Where you choose to build matters: the geography determines what resources are available, so a strategically placed mine might be worth considerably more than one built elsewhere.

Over time, you'll develop an industrial base, research new technologies, manufacture goods and build up a military. But rather than everything being locked behind a rigid progression system, almost everything in the game is an asset that can be bought, sold or traded. You might decide to become an industrial powerhouse, producing tanks and selling them to your neighbours, or perhaps you'd rather accumulate wealth, establish a trading network and become the world's most influential merchant.

Territory is similarly interesting. You can claim land and establish cities, but simply planting a flag doesn't mean anyone else has to respect it. Your cities provide a degree of protection over the surrounding area, but ultimately, if someone wants your land, they'll have to be prepared to fight for it. And if they manage to destroy your city, that protection disappears.

Warfare is deliberately slower and more strategic than a traditional RTS. You recruit troops, organise them into armies and send them across the map. Armies move in real time, with smaller, lighter forces generally travelling faster than large, heavily equipped ones. When opposing forces encounter one another, a battle develops. Rather than requiring players to micromanage every soldier, battles play out over hours, with casualties and reinforcements calculated periodically. You can commit more forces, withdraw, pursue retreating enemies or try to outmanoeuvre an opponent through a combination of speed and military composition.

The game world never really stops. Resources accumulate, armies travel and conflicts develop whether you're online or not. It's designed to be something you check in on throughout the day, make a few meaningful decisions, and then come back to see how things have unfolded.

Ultimately, there is no predetermined victory condition. You aren't necessarily trying to conquer the map or become the richest player. Perhaps you want to build an industrial empire, dominate a particular resource, become a military superpower, establish a thriving trading economy or simply survive between much larger neighbours.

## 1.1 Project objective

Develop a browser-based, multiplayer strategy game featuring a persistent shared world, player-controlled economic activity, resource production, building construction, asset trading and military conflict.

The initial MVP will support up to 16 players in one persistent world.

The game will not have a predetermined victory condition. Players will establish their own objectives through economic, territorial and military interactions.

The central gameplay loop is:

1. Establish buildings and acquire access to geographic resources.
2. Generate resources and manufacture useful assets.
3. Expand economic activity and develop military capabilities.
4. Trade assets with other players.
5. Deploy military forces to defend or contest locations.
6. Respond to other players' actions and emerging opportunities.
7. Continue developing the world indefinitely.

The MVP should demonstrate that these basic systems can produce interesting interactions without requiring complex AI, diplomacy, continuous simulation or elaborate game rules.

## 1.2 Design principles

The following principles should guide all implementation decisions.

**Persistent world**

The world continues progressing regardless of whether players are connected. Resources accumulate, construction completes, armies move and battles resolve while players are offline.

**Player-driven interactions**

Avoid artificial game objectives, mandatory progression paths, scripted conflict or ownership that only the rules protect. Borders keep others from building, but not from attacking what holds them (6.4).

**Economic flexibility**

Resources, buildings, units and manufactured goods should be represented as tradeable assets. The architecture must eventually accommodate more sophisticated financial instruments without requiring a fundamental redesign.

**Extensibility**

Individual game systems should be independent modules. Changes to combat mechanics should not require changes to resource production, for example.

**Server authority**

The server makes all consequential game decisions. Clients are responsible for presentation, input and graphical interpolation.

**Simulation-ready architecture**

The MVP uses timestamp-based calculations and timers that are read from the world (19.2). Interfaces between game systems should allow future replacement with continuously simulated systems.

# 2. MVP scope

## 2.1 Included functionality

The MVP must include:

- A single shared grid-based world.
- 2–16 registered players.
- Player authentication and persistent inventories.
- Terrain and geographic resource deposits.
- Buildings with individual inventories.
- Building construction, damage, repair and destruction.
- Periodic resource production.
- Automatic and manual resource collection.
- A configurable game clock.
- Basic research progression.
- Basic manufacturing.
- Military unit recruitment and storage.
- Army formation and deployment.
- Continuous-coordinate army movement.
- Army movement speed based on composition and size.
- Proximity detection and automatic battle formation.
- Battles involving multiple players and armies on either side.
- Periodic casualty calculations.
- Reinforcement and retreat mechanics.
- Pursuit of retreating armies.
- Land held by capitals and outposts (6.4).
- Direct player-to-player asset trading.
- A persistent asset transaction ledger.
- Farms, houses, food and builders' huts (added to Milestone 8 by the owner).
- Unit counters, stances, supplies, defensive fire and bombardment (added to Milestone 8 by the owner).
- Warehouses, convoys that can be raided, open trade listings and a commodities market (added after Milestone 8 by the owner).
- An administrative interface.
- Persistent world state and offline progression.

## 2.2 Explicitly excluded from the MVP

The following should not be implemented initially:

- Continuous server-side world simulation.
- Individual soldier positioning or pathfinding.
- Tactical real-time combat controls.
- Complex diplomacy or alliance systems.
- Roads, railways and transport networks beyond convoys (8.10).
- Population management beyond housing and food (7.5).
- Military upkeep beyond the supplies used in battle (14.9).
- Weather and seasons.
- NPC factions or computer-controlled players.
- Public auctions, order books, and exchanges between players other than open listings (10.1).
- Shares, derivatives and lending mechanics.
- Capturing buildings, and partial effects of damage.
- Player elimination.
- Victory conditions or global scoring.

The data model should not prevent these features being added later.

# 3. Technology stack

## 3.1 Recommended stack

| Component | Technology | Responsibility |
|---|---|---|
| Language | TypeScript | Client and server |
| Frontend | React | User interface |
| Game renderer | Phaser 4 | Map, sprites, camera and interactions |
| Build tooling | Vite | Frontend development and bundling |
| Backend | Node.js + Fastify | HTTP API and game commands |
| Database | PostgreSQL | Persistent game state |
| ORM | Drizzle ORM | Schema and database access |
| Real-time communication | Socket.IO | Notifications and updates |
| Validation | Zod | Request and data validation |
| Map editor | Tiled | Initial map creation |
| Deployment | Docker Compose | Application deployment |
| Administration | AdminJS or custom React interface | Player and world management |

Use a current supported Node.js release compatible with Fastify 5, and pin dependency versions for reproducible builds.

**Adopted versions (Milestone 1).** Node.js 26 LTS, pnpm workspaces, TypeScript 6.0, React 19, Phaser 4.3, Vite 8, Fastify 5, Socket.IO 4, Drizzle ORM 0.45 with the `postgres` (postgres-js) driver, Zod 4, PostgreSQL 18, Vitest for tests, and ESLint plus Prettier for linting and formatting. pnpm pins exact versions (`saveExact` in `pnpm-workspace.yaml`), and the lockfile is committed.

- *TypeScript 6.0 rather than 7:* TypeScript 7 (the native compiler) is available, but typescript-eslint does not support it yet. Type-aware linting is worth more than compile speed at this project size. Revisit when typescript-eslint supports 7.
- *No build step for internal packages:* workspace packages export their TypeScript source directly (`"exports": "./src/index.ts"`). Vite bundles it for the client and `tsx` runs it on the server. This keeps refactoring across packages instant. If start-up time matters for production, the server can be bundled later.

PostgreSQL should be used from the beginning. The relational structure, transactional economy and multiple concurrent players make it a good long-term fit.

## 3.2 Architectural approach

Use a modular monolith.

Do not introduce microservices.

The API, live events and background tasks run in one Node.js process, which is the only one that changes the world (4.3). Until 2027-01-01 the worker was a process of its own.

The suggested deployment is:

- One browser client.
- One Node.js server.
- One PostgreSQL database.

Initially, all server-side components can run on one VPS.

## 3.3 Source repository

Suggested repository structure:

```text
game/
│
├── apps/
│   ├── client/
│   │   └── src/
│   │       ├── game/
│   │       │   ├── scenes/
│   │       │   ├── entities/
│   │       │   ├── map/
│   │       │   ├── camera/
│   │       │   └── rendering/
│   │       │
│   │       ├── ui/
│   │       ├── hud/
│   │       ├── cards/
│   │       ├── windows/
│   │       ├── dialogs/
│   │       ├── components/
│   │       ├── screens/
│   │       ├── styles/
│   │       ├── api/
│   │       ├── sockets/
│   │       └── state/
│   │
│   ├── server/
│   │   └── src/
│   │       ├── api/
│   │       ├── authentication/
│   │       ├── administration/
│   │       ├── workers/
│   │       └── bootstrap/
│   │
│   └── shared/
│       └── src/
│           ├── definitions/
│           ├── types/
│           ├── schemas/
│           └── constants/
│
├── packages/
│   └── game-engine/
│       └── src/
│           ├── clock/
│           ├── events/
│           ├── economy/
│           ├── assets/
│           ├── buildings/
│           ├── research/
│           ├── manufacturing/
│           ├── military/
│           ├── combat/
│           ├── territory/
│           └── world/
│
├── database/                 (implemented as packages/db, see below)
│   ├── schema/
│   ├── migrations/
│   └── seeds/
│
├── maps/
│   └── alpha-world/
│
├── tests/
│   ├── integration/
│   └── simulation/
│
├── docker-compose.yml
└── package.json
```

The game-engine package is particularly important.

It should contain the actual game rules and calculations, without depending on Phaser, React or HTTP request objects.

For example, the economy module should expose operations such as:

```typescript
calculateProduction(...)
collectBuildingInventory(...)
startManufacturing(...)
```

It should not know anything about which player clicked a particular React button.

This makes the game logic easier to test and allows a future simulation engine to call the same domain operations.

### Implemented layout and dependency rules (Milestone 1)

The workspace packages are:

| Package | Path | Purpose | May depend on |
|---|---|---|---|
| 2027-01-01 | After M8 | 30.1 | Direction: a persistent real-time world simulation with the database for money, agreements and records, plus banks, market volatility, tariffs, storage caps and logistics (owner's decision). The staged plan is in the architecture review; sections here change as stages are built. |
| 2027-01-01 | After M8 | 26, 30.1, 22 | MVP declared reached; Milestone 9 and the roadmap dropped in favour of goal-by-goal work, its contents moved to the long-term register (owner's decision). Architecture review added. |
| `@vanguard/shared` | `apps/shared` | Data definitions (terrain, resources, ...), Zod schemas, API/socket types, constants | zod |
| `@vanguard/game-engine` | `packages/game-engine` | Pure game rules and the definition registry | shared |
| `@vanguard/db` | `packages/db` | Drizzle schema, migrations, database client | shared |
| `@vanguard/server` | `apps/server` | Fastify API, Socket.IO, background tasks, seed scripts | shared, game-engine, db |
| `@vanguard/client` | `apps/client` | React UI and Phaser rendering | shared, game-engine (display only) |

- **Database code lives in `packages/db`**, not a top-level `database/` folder. The server and the command-line tools both import it, and making it a workspace package gives it its own dependencies and typecheck. Seeding lives in `apps/server/src/bootstrap/seed.ts` because seeds should go through the same domain services as players (e.g. account registration), not raw inserts.
- **The game engine never imports UI, HTTP or database code.** An ESLint `no-restricted-imports` rule enforces this, and a `no-restricted-properties` rule bans `Date.now()` in the engine (rules receive game time from the caller).
- **The client may run engine rules, for display only (Milestone 3).** It uses them to preview placement and to count production up between server updates. Sharing the code means the preview and the server cannot drift apart. The server still validates every command from its own data, and its answer is the only one that counts.
- **Rule modules in the server may not read the wall clock.** ESLint bans `Date.now()` and `new Date()` without arguments in the server's assets, buildings, scheduler, clock and world modules. Real time enters only through the injected `WallClock`, so tests can control time.
- **Presentation data stays in the client.** For example, placeholder terrain colours live in `apps/client/src/game/rendering`, not in the shared definitions.
- **Tests:** unit tests sit next to the source as `*.test.ts`. Integration tests are in `tests/integration` and run against a real PostgreSQL test database (section 24.2).

# 4. Overall system architecture

## 4.1 High-level architecture

```text
                  BROWSER CLIENT
              ┌─────────────────────┐
              │                     │
              │    React UI         │
              │                     │
              │    Phaser Game      │
              │                     │
              └──────────┬──────────┘
                         │
                 HTTP + WebSocket
                         │
              ┌──────────▼──────────┐
              │                     │
              │    Fastify API      │
              │                     │
              │  Authentication     │
              │  Command handling   │
              │  Validation         │
              │                     │
              ├─────────────────────┤
              │    Worker tasks     │
              │                     │
              │  Due events         │
              │  Market prices      │
              │  Purging            │
              │                     │
              ├─────────────────────┤
              │  Queue of the world │
              │  one turn at a time │
              │    Game Engine      │
              └──────────┬──────────┘
                         │
                    PostgreSQL
```

## 4.2 Responsibility separation

### Client

The client is responsible for:

- Rendering terrain and buildings.
- Displaying armies and battles.
- Animating army movement.
- Displaying inventories.
- Displaying building information.
- Handling user input.
- Submitting player commands.
- Receiving server notifications.
- Interpolating visual positions using server-provided timestamps.

It must not independently decide whether a trade, construction, battle or movement order is valid.

### API server

The API server is responsible for:

- Authenticating players.
- Validating requests.
- Enforcing permissions.
- Processing player commands.
- Executing transactional game operations.
- Returning world and inventory information.
- Publishing notifications after successful operations.

### Background worker

"The worker" is the set of periodic tasks inside the server (19.3). It is responsible for:

- Processing scheduled game events.
- Calculating resource production.
- Completing construction.
- Advancing manufacturing and research.
- Checking army proximity.
- Resolving combat rounds.
- Completing battles.
- Applying retreat and movement consequences.
- Performing automatic resource collection.

It must be able to reconstruct what needs processing from the database after a restart.

### Who decides, and who carries out (transition plan stage 5d, 2027-01-01)

A decision about the game is a function in `packages/game-engine` that gets plain data and returns plain data: how much a building has made, which store takes it, who eats from where, what pays for an order, what an order at the market comes to, what becomes of the contents of a destroyed building. The server does the same four things around it every time:

1. read what the rule needs from memory (4.4);
2. call the rule;
3. write down the result with `postTransaction` and `changeRow`, or turn a refusal into an error message;
4. tell those who should know.

So a rule can be tested without a server or a database (`economy/rules.test.ts` takes a few milliseconds), and the same rule holds wherever it is used. What stays in the server is what has to do with the order of things: that a building is brought up to date before it is changed, and that auras are closed before they end (7.6). Armies, battles and convoys have worked this way from the start (14, 15).

| Rules | In the engine |
|---|---|
| Production, seasonal harvests | `economy/production.ts` |
| Collection, stores and their room, reach of capitals | `economy/collection.ts`, `economy/storage.ts` |
| Jobs, and what a building can make | `economy/recipes.ts` |
| Income, upkeep, people and food | `economy/income.ts`, `economy/upkeep.ts`, `economy/population.ts` |
| Who pays | `economy/needs.ts`, `economy/banking.ts` |
| Construction, builders, damage, repair, loot | `buildings/` |
| Research | `research/research.ts` |
| Market orders and prices | `economy/market.ts` |
| Trade terms, and the way of traded goods | `trade/` |

## 4.3 One process owns the world (transition plan stage 4a, 2027-01-01)

Everything that changes the world happens in one process, one turn at a time. That is what makes it safe to keep the world in memory (4.4): memory can only be trusted if nobody else changes what it stands for.

- **The queue** (`world/queue.ts`). Players' commands, due events, market steps, presence, a player's first visit with the starting grant, changes of the clock and of settings all wait in one queue, in the order they came. `runInWorld` and `commandWorld` (`world/commands.ts`) take a turn, bring the world up to date and run a command. `inTurn` takes a turn only. `readWorld` takes a turn to read. A turn must never wait for another turn: it would wait for ever, so that is refused.
- **What is overdue has a transaction of its own,** before that of the command. It has happened, even if the command is then refused. If nothing is overdue, there is one transaction only.
- **What does not queue:** logging in, reading what is only in the database (history, trades, prices), preferences, cleared graves, and purging finished rows. They do not change the world. Their transactions use `transact` (`realtime/live.ts`) if they publish events.
- **One server per world** (`claimWorld` in `app.ts`, `holdLock` in `packages/db`). At start-up the server takes a PostgreSQL advisory lock named after the world, and holds it on a connection of its own. A second server waits 15 seconds, for a restart, and then refuses to start. A crash frees the lock at once.
- **If that connection breaks** (the database restarts, or `pnpm reset`), another server could take over. So the queue refuses every turn with status 503 until the lock is back, which the server tries four times a second. That includes reading the world, because another server may have changed it. When the lock is back, the world is loaded again.
- **Tools that write to a world from outside** (`pnpm db:seed`, `pnpm world:import`) need the same lock, so they refuse while a server runs. `pnpm reset` takes the lock from the server and gives it back when it is done.
- **Live events wait for the commit** in memory and then go straight to Socket.IO (21).

**Who holds what.** "Now" is after stage 4c. Memory holds nothing that cannot be read from the database again, until stage 5.

| State | Before stage 4 | Now | After stage 5 |
|---|---|---|---|
| Terrain, definitions, deposits | Files and database, partly cached in memory | Memory | Same |
| Buildings, armies, convoys, battles, jobs, research | Database; loaded for each command and thrown away | Memory; each change is saved at once | Memory; what only time changes is saved every few seconds |
| Goods in stores | Database, changed by the ledger | Memory and database together, by the ledger | Memory; no ledger |
| Timers of the world | `scheduled_events` | Read from the world itself (19.2) | Same |
| Timers that failed | `scheduled_events` | Memory and the log | Same |
| Clock, presence | Database | Memory; each change is saved at once | Same |
| Coins, trophies | Database | Database, with a copy in memory for reading | Same for coins; trophies to be decided |
| Trades, market prices | Database | Database; of open offers also a copy in memory, for when they run out | Same; offered goods are set aside in memory |
| Accounts of players, settings, history | Database | Same | Same |
| The right to change the world | Either process, by a row lock in the database | The server, by its queue | Same |
| Live events before the commit | Database (`NOTIFY`) | Memory | Same |

There are no row locks: the queue makes them unnecessary.

## 4.4 The world in memory (transition plan stage 4b, 2027-01-01)

The server loads the world once, when it is first needed, and answers from memory after that. A command no longer reads the world from the database (18.16).

- **What is in it** (`world/memory.ts`): worlds, clocks and their history, presence, deposits, buildings, jobs in progress, research, active armies, battles, travelling convoys, accounts, balances, bank accounts, unique assets and open trade offers. They are the rows of the database, found by key or by an index such as "buildings of this player" (`world/tables.ts`). Rows that are finished drop out. Destroyed buildings stay, because they count for what a player gets for free.
- **What is not:** the contents of trades, market prices, finished battles, the journal, other history, sessions and settings.
- **All balances are in it, coins and trophies too.** The first plan left those out. But they move through the same function as goods, and "every balance" is a simpler rule than a list of exceptions.
- **Writing (stage 5a).** A change happens in memory: `addRow` and `changeRow`. The turn ends with one save (`world/saving.ts`), which writes each changed row as it is in the end, with only the columns that differ, and the lines of history with them (`addHistory`, the journal). So it does not matter how often something changed. Code that lets the database read or refer to something the turn has changed calls `saveChanges(tx)` first. `remember`, which keeps what a statement returned, is left for preparing a world and its clock.
- **What the world does by itself is saved a little later (stage 5c).** Finished batches and the hourly collection happen all the time, so they are turns in memory alone, without the database (`runRoutine` in `world/queue.ts`, `isRoutine` in `scheduler/handlers.ts`). They are saved together with the next command or anything else that is saved, and every 5 seconds at the latest (`SAVE_INTERVAL_MS`; 0 saves every turn, as in most tests). The server also saves before it stops.
  - **Nobody can lose what they were told.** Commands are saved before they are answered, and so is everything that sends a player more than a hint to look again: battles, arrivals, buildings that are finished, a factory that has run out of something. Only what may be told twice waits.
  - **Every save is whole.** It is one transaction with everything since the last one, never a part of it. So the database always has a moment that really was, and `ledger:verify` can run at any time.
  - **After a crash, what was not saved happens again.** It is still due, at the same game time, and with the same result, because nothing in it is left to chance. The same goes for a save that fails: the world is loaded again.
  - **Statistics may be 5 seconds behind:** the totals per day and the economy page read the database.
- **Rows are what the database would have made.** `world/rows.ts` fills in the defaults of the columns, and keeps the keys of JSON objects in the order of PostgreSQL. Otherwise a restart could change the order in which something is calculated. Constraints are still checked by the database, when the turn saves.
- **Reading.** Code asks `memoryOf(tx)`, mostly through loaders such as `loadBuildings`. This works only inside a turn and throws elsewhere, so nobody sees a change that may still be taken back. Pages use `readWorld`, which waits for the running turn.
- **Rows are frozen.** Code that wants to calculate on one makes a copy. Otherwise it could change the world without saving it.
- **If a command is refused** (`AppError`), its changes are taken back one by one, and nothing is loaded. What was not saved before it still waits to be.
- **After any other failure the world is loaded again,** because nobody knows what the database has: even a commit that reported an error may have worked. Loading takes about 0.1 s with 830 buildings.
- **Names of players** are read when a player enters the world, and never change.
- **`pnpm world:verify`** asks the running server, as the seeded administrator, to compare its memory with the database (`POST /api/admin/world/verify`). A difference is a bug. It is logged, and the server loads the world again.

**To change a table of the world by hand,** stop the server first. It would not notice, and would go on with the old values.

## 4.5 What a player may know (transition plan stage 4d, 2027-01-01)

One module decides how much of something a player is shown: `visibility/knowledge.ts`. Everything that shows a building, army, convoy or battle asks it, so that the fog of war (stage 7) changes one place.

| Answer | When | What is shown |
|---|---|---|
| `everything` | It is their own | All of it, orders and contents included |
| `inside` | A radio tower listens in (12.7), or they fought in the battle | Also what it is made of, with decoys as what they look like |
| `outside` | Otherwise | Where it is, whose it is and how large |
| `nothing` | Never yet | Nothing: for the fog of war |

Whether a client is told of something at all depends on where it looks as well (21.1).

# 5. Game clock and progression

## 5.1 Clock architecture

Game time must be independent of the server's wall clock.

Implement a global game clock with:

- Current game timestamp.
- Real-world timestamp at the last clock adjustment.
- Game speed multiplier.
- Paused state.

Suggested database record:

```text
GameClock:
    anchor_real_time
    anchor_game_time
    speed_multiplier
    paused
```

The current game time is calculated as:

```text
game_now =
    anchor_game_time
    + (real_now - anchor_real_time)
      * speed_multiplier
```

When the speed multiplier changes, update both anchor timestamps inside a transaction before applying the new multiplier.

All game calculations should use game time.

Real-world timestamps should still be recorded for auditing, administration and debugging.

## 5.2 Default configuration

```json
{
  "speedMultiplier": 1.0,
  "paused": false,
  "proximityCheckIntervalSeconds": 60,
  "battleResolutionIntervalSeconds": 300
}
```

The actual values should be configurable through the administration interface.

At normal speed, a five-minute battle interval means five real-world minutes.

At 10x speed, it means five game minutes elapsing every 30 real-world seconds.

## 5.3 Client time synchronisation

The server should supply the current game timestamp whenever a client connects or requests a world snapshot.

The client should maintain a local approximation of game time between synchronisations.

This avoids relying on individual players' computer clocks.

The server remains authoritative.

## 5.4 Implementation (Milestone 3)

- **One clock row per world** (`game_clocks`), holding the anchors from 5.1. The formula is a pure engine function (`gameTimeAt`). The row is read inside each command's own transaction and never cached, so the API and the worker always agree.
- **Changing speed or pausing re-anchors the clock first.** Game time therefore never jumps, and never runs backwards.
- **Game time starts equal to real time** when a world is created. At 1× without pauses it stays equal to it. After a speed-up it runs ahead permanently; there is no way to rewind.
- **Which timestamps are which.** `created_at`, `updated_at`, `processed_at` and `retry_at` are real time, for auditing. So do the timers that follow real time (5.6). Every other timestamp on a game table is game time.
- **Speed limits:** 0.01× to 3600× (one game hour per real second). `INITIAL_GAME_SPEED` sets the speed of a newly created world.
- **Client synchronisation:** the clock state arrives with `session.ready` on every connection and with `world.clock.changed`. The client anchors it to `performance.now()`, a monotonic timer, so a wrong or changing computer clock has no effect.

## 5.5 What players see: days and real dates (owner's decision, 2026-12-31)

Rules and stored timestamps use game time, as before. Only the display changed:

- **The time of the world is a day counter:** "Day 12, 07:05", counted from the start of the world (`gameDayAt`). A day has 24 game hours.
- **Everything that happened is dated in the real world,** in the player's own time zone: battles and their rounds, trophies and the asset history.
- **The current clock settings cannot tell a real date,** because the speed may have been different then. So `game_clock_points` keeps a pair of real and game time from the start of the world and from every change of speed or pause. Between two pairs the clock ran evenly, so `realTimeAt` in the engine interpolates. After the last one it uses the current speed. What happened at the very moment of a pause is dated to its beginning.
- **The alternative was a second, real timestamp on every event.** That would need a column in each table, and it would be wrong when the worker was late: what is due at 14:00 happened at 14:00, whenever it was processed.
- Clients load the points from `GET /api/world/timeline` when they connect and whenever the clock changes.
- **Worlds from before migration `0015`** get their points from the ledger, which recorded both times whenever a player gave a command. Their older dates are accurate to a few minutes, except where nobody played while the speed was changed.

## 5.6 Two clocks (transition plan stage 0, 2027-01-01)

Every timer follows one of two clocks, chosen on purpose.

| Follows game time | Follows real time |
|---|---|
| Production, construction, repairs, research, armies, convoys, battles, people and income | Trade offer expiry, how long a player has been away (8.3), and the server tariff (9.8) |

- **Game time** is the world's own: it follows the speed setting and stops while the game is paused.
- **Real time** does neither. It is for agreements between players and for the players themselves, who do not live any faster because the world does. Market prices follow it too (10.6), and tariffs of bank owners and player characters are to (transition plan).
- **In the code,** every timer says which clock it follows in `scheduler/timers.ts` (19.2).
- **A real-time timer takes its place among the game timers** by the game time of its moment (`gameTimeAtReal`, from the stored timeline of 5.5). Its handler works at that game time, so it makes no difference how late the worker is. A real moment during a pause has the game time at which the world stands.

# 6. World map and geography

## 6.1 Map structure

The MVP will use a finite, grid-based world.

Suggested initial map:

- 64 × 64 tiles.
- Each tile represents one world coordinate unit.
- Each tile has terrain and resource properties.
- Buildings occupy individual tiles.
- Army positions use continuous coordinates independent of the tile grid.

A tile is identified using:

```text
x: integer
y: integer
```

A building placed on tile (20, 30) is represented by that coordinate.

Armies can occupy coordinates such as:

```text
x: 20.35
y: 30.82
```

The grid is a construction and geographic reference system, not a military movement constraint.

## 6.2 Terrain definitions

> [!WARNING]
> Terrain and resource distributions are work-in-progress and are likely to change. These notes are provided only as reference. It is likely that the current implementation has far more or different terrain and resource definitions.

Initial terrain types:

| Terrain | Properties |
|---|---|
| Grassland | General construction |
| Forest | Lumbermill production |
| Hills | Mineral deposits |
| Mountains | Mineral deposits, restricted construction |
| Water | restricted construction |
| Desert | General construction, limited resources |

These are data definitions rather than hardcoded conditions. What a terrain `blocks` has to go round it (12.8).

Each terrain type can have configurable properties, allowing additional terrain types later.

For the MVP, terrain does not modify army movement speed.

**Definition format (implemented in `apps/shared/src/definitions/terrain.ts`).** Each terrain is a plain data record, validated by a Zod schema:

```text
id                   stable snake_case key, e.g. "mountains"
name, description    display text
constructionPolicy   "general" | "restricted" | "none"
naturalResources     resource ids that may occur as deposits on this terrain
```

- `general`: any building may be placed unless the building restricts its own terrain.
- `restricted`: only buildings that explicitly list this terrain may be placed. This is how "Mountains: restricted construction" will work: the mine definition (Milestone 3) will list `mountains` as allowed terrain.
- `none`: nothing may be built (Water).

Placement rules ask the building definitions which terrains they allow, rather than terrains listing buildings, so adding a new building never requires editing terrain data.

> [!WARNING]
> Terrain and resource distributions are work-in-progress and are likely to change. These notes are provided only as reference. It is likely that the current implementation has far more or different terrain and resource definitions.
Initial values:

| Terrain | constructionPolicy | naturalResources |
|---|---|---|
| Grassland | general | none |
| Forest | general | wood |
| Hills | general | iron, copper, gold |
| Mountains | restricted | iron, copper, gold |
| Water | restricted | crude_oil |
| Desert | general | gold |

**Validation.** At start-up, the server and worker load every definition through the game engine's `createDefinitionRegistry`. It checks each record against its schema, rejects duplicate ids, and checks cross-references (e.g. a terrain naming a resource that does not exist). Invalid game data stops the process at start-up instead of surfacing later as a confusing rule error.

## 6.3 Resource distribution

> [!WARNING]
> Terrain and resource distributions are work-in-progress and are likely to change. These notes are provided only as reference. It is likely that the current implementation has far more or different terrain and resource definitions.

Every tile can contain zero or more resource deposits.

Suggested resource types:

- Iron.
- Copper.
- Gold.
- Wood.
- Crude Oil

Each deposit contains:

```text
resource_type
abundance_grade
optional_remaining_quantity
```

The MVP should use static abundance grades.

**Abundance grades (implemented in `apps/shared/src/definitions/resources.ts`).** Grades are data, ordered by `rank`. Each has a `productionMultiplier` applied to a building's base extraction rate. These are initial balance values, to be tuned:

| Grade | Rank | Production multiplier |
|---|---|---|
| Poor | 0 | 0.5 |
| Moderate | 1 | 1.0 |
| Rich | 2 | 1.5 |
| Exceptional | 3 | 2.0 |

Resources are defined with `id`, `name`, `description` and `category` (`mineral` or `organic`). In Milestone 3 each resource id becomes the key of a fungible asset definition (section 9.2).

Resource extraction should be affected by deposit quality and building efficiency.

Resource depletion can be introduced later.

## 6.4 Territory

Capitals hold the land around them, and outposts extend it. Nobody else can build on land that is held. It does not stop armies: they march, fight and lay siege across borders as before.

Before 2027-01-02 the only land of a player was a circle around each capital. Borders that come from buildings and terrain look more natural, and give an attacker something to cut off.

### The rule

- **Land comes from buildings.** A building whose definition has `territory` (7.2) is a source of land. It spreads over the map up to its `reach`, and each tile costs the `landCost` of its terrain. So a border is round on open ground, and closer behind mountains and water.

| Source | Reach | Needs a connection |
|---|---|---|
| Capital | 8.5 | No |
| Outpost | 5.5 | Yes |

| Terrain | Cost of a tile |
|---|---|
| Grassland | 1 |
| Desert | 1.15 |
| Forest | 1.3 |
| Hills | 1.5 |
| Mountains, water | 2.2 |

- **First come, first served.** A tile that several sources reach belongs to the one that was finished first. A new capital or outpost never takes land from anyone; for that, the older building has to go.
- **Outposts need a connection.** An outpost holds land only while a chain leads from it to a capital of its owner, where each building stands within the reach of the one before. The chain does not care who holds the land in between. An outpost without one still stands and houses its garrison, so it can be a forward base.
- **Only what works holds land.** That is a finished building, and for an outpost also an undamaged one. An army that damages one outpost can cut off all those behind it, until it is repaired. Capitals work while damaged.
- **Buildings stay.** When a border moves, nothing that stands is lost or stops. Borders only decide where something new can be built (6.5).
- **Claims without a building behind them,** which several players could make to the same tile, were planned for the MVP. They are dropped for now (owner's decision, 2027-01-02).

What a capital does for armies and goods does not follow borders. It has circles of its own (16.1, 8.9), and the map shows them only while the capital is selected.

### How it is worked out

`Territory` in the engine (`world/territory.ts`) keeps the land of a world. It is given all sources, and updates only what differs from the last time.

- **Spreading** is a search for the cheapest way (Dijkstra) with steps to 16 neighbours: straight, diagonal, and like a knight in chess. With 8 neighbours, circles would be octagons. A diagonal step counts the cheaper tile beside it too, so a river one tile wide has no gaps.
- **The reach of a building is kept,** because the terrain never changes. It is worked out once.
- **Zones** are the chunks of the map, 32 x 32 tiles (6.7). Only zones touched by a source that appeared, went, or won or lost its connection are painted again. Only zones that then look different get a new version. Zones without land take no memory.
- **The server** (`territory/service.ts`) derives land from the buildings in memory and never saves it. It compares the buildings with what it last saw whenever somebody asks, so no command can forget to report a change, and a command that fails leaves nothing behind.

**No worker thread.** Time on the owner's machine, in ms, with made-up worlds full of sources:

| World | Sources | Everything, at the start | One building changes (median, slowest 1%) | Nothing changed |
|---|---|---|---|---|
| 128 x 128 | 100 | 3 | 0.02, 0.15 | 0.00 |
| 1024 x 1024 | 2,000 | 31 | 0.37, 0.81 | 0.03 |
| 4096 x 4096 | 20,000 | 323 | 5.8, 8.7 | 0.28 |

A change is so cheap that a worker would gain nothing: the sources would have to be copied to it and the result back. Worse, commands would be checked against borders that may be out of date. If worlds ever become so large that this matters, the connection check, which looks at all sources, is the first thing to make incremental.

Clients get the land of the whole world once, and then only zones that changed (21.1). How it is drawn is in 17.2.

## 6.5 Building placement

All buildings occupy one tile in the MVP.

Placement validation checks:

1. The tile exists.
2. The terrain permits the building.
3. The tile is not already occupied.
4. The tile is not the land of another player (6.4).
5. The player has sufficient construction resources.

Buildings may otherwise be placed anywhere.

Multiple buildings belonging to one player do not need to form a connected settlement.

**Implementation (Milestone 3).** The rules are the pure engine function `validatePlacement`, which reports the first rule broken with a code and a message. The server runs it on every request, and the client runs it to explain why something cannot be built. Details:

- **One building per tile, and one building per deposit.** Two mines cannot work the same iron deposit. A tile with two deposits still holds only one building.
- **Deposit choice.** Mines need a deposit on their own tile. Lumbermills need a wood deposit on their own tile or one of the eight neighbours. If there is a choice, the player makes it.
- **Capital protection** is a circle: a tile is protected when the straight-line distance between tile centres is at most the radius. It applies only to *active* capitals of *other* players. The protected areas of two rival capitals may overlap, as long as neither capital tile is inside the other's circle. Existing buildings are unaffected when a rival capital appears.
- **Destroyed buildings** no longer count (Milestone 7): their tile, deposit and protected land are free at once.
- **Concurrency.** Construction commands in a world run one at a time (a lock on the world row), because protection depends on buildings on other tiles, which unique indexes cannot check. Partial unique indexes on tile and deposit are a second line of defence.

## 6.6 Map authoring, generation and import (Milestone 2)

**Source of truth.** A world starts as a **Tiled map file** in the repository, `maps/<key>/<key>.tmj`, which is imported into the database once. After import the **database is authoritative**, and the file is only the starting point. Later world changes (admin edits, captured territory and so on) happen in the database, not in the file.

**Generated starting map.** No hand-made map exists yet, so Alpha World is generated procedurally and written out as a Tiled map (`pnpm map:generate`). It can be opened, hand-edited in Tiled and re-imported. The generator lives in `packages/game-engine/src/world/generation.ts` and is deterministic: the same seed and settings always produce the same map. The default seed is derived from the map key, so `alpha-world` always regenerates identically.

1. Two fractal value-noise fields are computed: elevation (4 octaves) and moisture (3 octaves).
2. Elevation is lowered towards the edges, so the world tends to read as a continent with coasts.
3. Terrain is assigned by **quantiles**, not fixed thresholds, so every seed gives predictable proportions:
   - the lowest 14% of elevation is water;
   - the highest 6% is mountains, and the next 12% is hills;
   - remaining land is split by moisture: the wettest 32% is forest, the driest 14% is desert, and the rest is grassland.
4. Every tile rolls once for each resource its terrain allows (section 6.2), with per-terrain chances. For example, mountains have a 25% chance of iron, 16% copper and 6% gold. Abundance grades are drawn from weights (35/40/20/5 for poor → exceptional), with better odds on mountains.

All of these numbers are data (`DEFAULT_GENERATION_SETTINGS`) and are expected to be tuned. Randomness uses a seeded PRNG (mulberry32), never `Math.random()`.

**Tiled conventions (the importer's contract).**

| Element | Convention |
|---|---|
| Map | Orthogonal, fixed size (not infinite). The map size becomes the world size. |
| Terrain | A tile layer named `terrain`, with **CSV** tile data (Tiled: Map Properties → Tile Layer Format → CSV). Every cell must be filled. |
| Terrain types | Each tileset tile carries a custom string property `terrain` whose value is a terrain id (e.g. `forest`). Any tileset image can be used, as long as its tiles carry the property. Flip/rotation flags are ignored. |
| Deposits | An optional object layer named `resources`. Each object marks one deposit on the tile under its centre, with string properties `resource` (resource id) and `abundance` (grade id). Points, rectangles and tile objects all work. |
| Tilesets | Embedded or external (`.tsj`, resolved relative to the map file). |

The provided tileset `maps/alpha-world/terrain.tsj` uses the placeholder terrain sheet, so the map looks the same in Tiled as in the game.

**Validation.** Both the importer and the generator run `validateWorldMap`. A map is rejected unless:
- every tile has a known terrain;
- every deposit is in bounds, references a known resource and grade, and sits on terrain whose `naturalResources` include that resource;
- no tile has two deposits of the same resource.

Errors list every offending tile, so they can be fixed in Tiled.

**Import.**
- `pnpm world:import [--key k] [--file f] [--replace]` writes the map into `worlds`, `world_tiles` and `tile_resource_deposits` in **one transaction**, so a failed import leaves nothing behind.
- An existing world is never overwritten unless `--replace` is given. `--replace` deletes the old world by cascade and is a development tool only. It is refused once the world has any ledger transactions, because replacing the map would destroy player assets. To start over in development, use `pnpm reset` (below).
- `pnpm db:seed` imports the configured world (`WORLD_KEY`, default `alpha-world`) if it is missing, so a fresh checkout needs only `db:migrate` + `db:seed`.

**Starting over (Milestone 4).** `pnpm reset` deletes everything in the development database (accounts, world, ledger) and recreates it, with the administrator account and the world.
- `pnpm reset` keeps the current map. `--new-map` generates one from a random seed, and `--seed <number|text>` from a chosen seed. A new map has the size of the current one and overwrites `maps/<key>/<key>.tmj`, including edits made in Tiled.
- It asks for confirmation unless `--yes` is given. It works only on a database on the same machine and refuses to run in production.
- **Size.** Alpha World is 128×128 tiles since 2026-12-30, twice as wide and high as before (four times the area). `pnpm map:generate --width --height` makes other sizes.
- The new map is generated and validated before anything is deleted. A running `pnpm dev` recovers by itself; players must log in again.

## 6.7 Chunks and the overview (transition plan stage 1, 2027-01-01)

The client never loads the whole map, so that a world can be far larger than 128 x 128.

- **Chunks** are squares of 32 x 32 tiles (`CHUNK_SIZE`) with their terrain and deposits. Chunk (cx, cy) starts at tile (32 cx, 32 cy), and those at the edge are smaller. The client asks for the ones in view, up to 16 at a time, keeps 64 that nobody looks at, and drops the ones unused for longest.
- **The overview** is the whole world in low resolution: every `step`-th tile. It is sent once, at the start. It fills the screen when zoomed out, and the holes where a chunk has not arrived.
- **A tile can therefore be unknown.** Cards and placement say that it is loading, and ask for the chunk. The server decides as before.
- **Chunks concern what is sent, not what is stored.** The database still has a row per tile.
- **Buildings, armies and convoys of others** are sent for the same chunks (21.1).
- **Measured 2027-01-01** in headless Chrome: on a 400 x 400 world the first load is 800 KB, and a minute without doing anything costs 23 KB. Before, on 128 x 128, that was 1,424 KB and 3,213 KB. It draws 60 frames a second at every zoom.

# 7. Buildings

## 7.1 General building model

Every building should be an individually identifiable asset.

A building instance contains:

```text
building_id
asset_instance_id
building_type
owner_id
tile_x
tile_y
health
construction_status
construction_started_at
construction_completes_at
inventory_account_id
last_production_at
```

Buildings should have configurable:

- Construction cost.
- Construction duration.
- Resource production rates.
- Storage capacity.
- Research or manufacturing capabilities.
- Special effects.

Use data-driven definitions rather than individual hardcoded building classes.

## 7.2 Initial building catalogue

### Capital

Primary functions:

- Holds the land around it (6.4).
- Provides a defensive military bonus.
- Gives access to the main inventory: goods move by hand between it and stores nearby (8.9).
- Establishes a protected construction zone.
- Can be traded as a unique building asset.
- Can be destroyed through military action.

A player may own multiple capitals.

There is no settlement hierarchy or concept of a single global capital.

The capital should have configurable:

```text
protection_radius
defence_bonus
inventory_radius
health
construction_cost
construction_time
```

For the MVP, use the same radius for defensive protection and access to the main inventory unless testing identifies a reason to separate them.

Example starting configuration:

```text
Reach of its land: 8.5 (6.4)
Support radius: 6 tiles
Defence bonus: +20%
```

These are balancing parameters, not permanent rules.

**Income.** Every finished capital supplies its owner with 10 wood and 10 iron per game day (8.6). It keeps a player who has spent everything from being stuck. The first mine and lumbermill are free as well (`freeFirst`).

**Names (Milestone 6).** A player can name a capital by selecting it on the map. Names have at most 24 characters, are visible to everyone and can be changed at any time; an empty name removes it. Administrators can rename any capital. Names do not have to be unique.

### Mine

Generates:

- Iron.
- Copper.
- Gold.

Each mine must be placed on a tile containing a suitable deposit.

The player selects which deposit the mine extracts when constructing it.

Production is calculated using:

```text
base_production_rate
× deposit_abundance
× building_efficiency
```

A mine extracts one selected resource at a time in the MVP.

### Lumbermill

Generates wood.

Must be constructed on or adjacent to suitable forest terrain.

Production is based on the geographic resource grade.

**Implemented (Milestone 3).** A lumbermill needs a wood *deposit* on its own tile or a neighbouring one, not just forest terrain, so that its output has a resource grade.

### Definitions implemented in Milestone 3

Definitions live in `apps/shared/src/definitions/buildings.ts` and are validated at start-up. All numbers are provisional.

| Building | Terrain | Cost | Build time | Output per hour (moderate deposit) | Health |
|---|---|---|---|---|---|
| Capital | grassland, forest, hills, desert | 300 wood, 150 iron, 50 copper, 25 gold | 6 h | none | 1000 |
| Mine | hills, mountains, desert, grassland | 60 wood, 20 iron | 2 h | 10 iron, 8 copper or 3 gold | 100 |
| Oil Rig | water | 100 iron | 3 h 40 min | 50 crude oil | 100 |
| Lumbermill | forest, grassland, hills, desert | 40 wood, 10 iron | 1 h | 12 wood | 100 |

A definition consists of `placement` (terrain, deposit rule), `construction` (cost, duration, `freeFirst`; see below), `production` (base rate per resource, storage hours), `effects` (`inventoryRadius`, within which goods move by hand, and `supportRadius`), `territory` (6.4) and `health`. Adding a building that fits these fields needs no code, apart from a sprite frame.

**Any goods can be a price (2027-01-01, owner's request).** The `cost` of a building and of a research project is any mixture of resources and items, coins included, such as `{ wood: 200, engines: 5, coins: 100 }`. Goods are paid like everything else, from the main inventory and then the warehouses (8.8), and coins from the account that the player chose (9.8). Repairs cost their share of it (16.5). Units cannot be a price: they live in garrisons and armies, never in the inventory that prices are paid from. The registry refuses such a definition at start-up.

**Starting position.** A new player receives a grant of 500 wood, 200 iron, 100 copper and 50 gold, and founds their **first capital free and instantly**, on any valid tile they choose. The same goes for the first mine and the first lumbermill (`freeFirst`). Each is a one-off: losing or selling it does not earn another. What a player has had free is counted in `building_foundings` (18.4), not read from the ledger. Later ones cost the normal price and time.

**Each capital is dearer than the last (2027-01-02, owner's request).** A definition can set `construction.costMultiplier`; the capital has 3. The next one costs the list price times the multiplier to the power of the number of that type the player holds, including those under construction: with one capital the next costs 3 times the list price, with two 9 times. It is worked out when it is ordered (`constructionCost` in `buildings/costs.ts`), from what stands at that moment, so a capital that is destroyed, sold or taken down makes the next a third as dear. Any building can have a multiplier, whole or not. Repairs still go by the list price (16.5).

**A lost capital is replaced (Milestone 7).** A player whose last capital was destroyed founds the next one free as well (`freeAfterLoss`). Without a capital there is no income (8.6), so there would be no way back, and the MVP has no player elimination (2.2). Each capital lost earns at most one, and only while the player has no other. It is judged by destroyed buildings, so a capital that is sold (Milestone 8) does not count.

**Capitals in Milestone 3** protected land and collected resources. Since 2027-01-02 stores collect instead (8.3). The defence bonus and sieges came with Milestone 7 (16).

### Definitions implemented in Milestone 4

All four can stand on grassland, forest, hills or desert, and need no deposit.

| Building | Cost | Build time | Purpose | Health |
|---|---|---|---|---|
| University | 150 wood, 80 iron, 40 copper, 20 gold | 4 h | 10 research points per hour (11.1) | 200 |
| Factory | 150 wood, 100 iron, 40 copper | 4 h | Manufactures goods and equipment (11.2) | 200 |
| Barracks | 120 wood, 40 iron | 2 h | Recruits soldiers and garrisons units (12.2) | 200 |
| Outpost | 80 wood, 20 iron | 1 h | Garrisons units, but cannot recruit. Extends the land of a capital (6.4) | 150 |

The definition gained two optional fields: `research` (points per hour) and `garrison` (units may be stationed here). What a building can make is not part of its definition: each recipe names the buildings it is made at.

### Definitions added in Milestone 7

| Field | Meaning | Who has it |
|---|---|---|
| `garrison` | Units can be stationed here, and come out if the building is attacked (16.3) | Capital, university, barracks, outpost |
| `garrison.defensiveRadius` | The building has a defensive setting with this radius (16.4); null if not | Barracks and outpost: 2 tiles |
| `worksWhileDamaged` | Damage does not stop it (16.5) | Capital |
| `housesBuilders` | The owner has this many more builders (7.4) | Builders' hut: 1 (since Milestone 8) |
| `construction.freeAfterLoss` | Free again after the last one was destroyed | Capital |
| `effects.defenceBonusPercent` | Bonus for the owner's armies within `effects.supportRadius` (16.6) | Capital: 20, within 6 tiles |
| `territory` | The building holds land: its `reach`, and whether it is `independent` or needs a connection (6.4) | Capital: 8.5, independent. Outpost: 5.5 |

To let another building house guards, give its definition `garrison: { defensiveRadius: null }`. No code changes.

### Definitions added in Milestone 8

| Building | Terrain | Cost | Build time | Purpose | Health |
|---|---|---|---|---|---|
| Farm | grassland, hills | 40 wood, 10 iron (first free) | 1 h | 20 of the chosen crop per hour (8.7) | 100 |
| Houses | grassland, forest, hills, desert | 60 wood, 10 iron | 30 min | Homes for 50 people; needs a finished farm | 100 |
| Builders' Hut | grassland, forest, hills, desert | 80 wood, 20 iron | 30 min | One more builder; needs 100 people of its own | 100 |
| Bank | grassland, forest, hills, desert | 100 wood, 60 iron, 30 copper, 10 gold | 2 h | The commodities market (10.6) and an account for 10,000,000 coins (9.8) | 150 |
| Watchtower | grassland, forest, hills, desert | 100 wood, 30 iron | 1 h | Shoots at soldiers (16.8); research | 150 |
| Bunker | the same, and mountains | 100 wood, 200 iron, 50 copper | 4 h | Fortified, gives cover, shoots, houses guards; research | 600 |

| Field | Meaning | Who has it |
|---|---|---|
| `housing.capacity` | People live here and eat every hour (7.5) | Houses: 50 |
| `peopleRequired` | Each one needs this many housed people of its own | Builders' hut: 100 |
| `construction.requiresBuilding` | Can only be built by an owner who has a finished one of these | Houses: farm |
| `construction.requiresResearch` | Can only be built after this research | Watchtower, bunker |
| `trading` | Its owner can trade while it stands whole (10.3) | Trading post (the bank in Milestone 8) |
| `cover` | Own armies within 1 tile take this percent less damage (14.11) | Barracks and outpost 15, bunker 40 |
| `fortified` | Weak siege weapons do a quarter of their damage to it (16.2) | Capital, bunker |
| `guns` | Fires at enemies who come close (16.8) | Watchtower, bunker |

### Definitions added by the logistics overhaul (2026-12-31)

| Building | Terrain | Cost | Build time | Purpose | Health |
|---|---|---|---|---|---|
| Warehouse | grassland, forest, hills, desert | 120 wood, 40 iron | 1 h 30 min | Stores 100,000 goods (8.9) | 200 |
| Trading post | grassland, forest, hills, desert | 120 wood, 40 iron | 1 h 30 min | Trading with players (10) | 150 |
| Keep | grassland, forest, hills, desert | 400 wood, 600 iron | 6 h | Room for 1,000,000 looted goods (8.13) | 600 |
| Chicken farm | grassland, hills | 60 wood, 10 iron | 1 h | Eggs, chicks and chicken (8.7); needs a farm | 100 |
| Cow farm | grassland, hills | 80 wood, 20 iron | 1 h 30 min | Steak (8.7); needs a farm | 100 |
| Fishery | water | 80 wood, 10 iron | 1 h 30 min | 15 fish per hour | 100 |

| Field | Meaning | Who has it |
|---|---|---|
| `storage.capacity` | Stores goods (8.9) | Storage hut 10,000, warehouse 100,000, keep 1,000,000, fulfillment centre 10,000,000 |
| `recycles` | Destroys `perHour` of the goods in it, each with a chance of `coinChancePercent` of a coin (8.16). Needs storage that neither collects nor supplies | Resource recovery centre: 1,000 an hour, 10% |
| `storage.collects`, `storage.supplies`, `storage.radius` | Whether its owner can have it collect from, and supply, what is within the radius (8.9). Without either there is no radius | Storage hut: both, 3 tiles. Warehouse: both, 5 tiles. Fulfillment centre and keep: neither |
| `storage.lootOnly` | Takes what its owner has taken from others, and nothing else (8.13). Excludes the two above | Keep |
| `market` | Its owner can use the commodities market while it stands whole (10.6) | Bank |
| `bank.limit` | Its owner has an account in it, for this many coins (9.8) | Bank |
| `production.baseRatePerHour` with several entries and no deposit | The owner chooses one of them (8.7) | Farm |
| `production.seasonal` | A harvest on top, every so many months (8.7) | Farm: 200 sunflowers, 3 months |
| `recipeMode` | `batch`, `continuous`, or `either` for the owner to choose (11.2) | Factory: either |

To turn another building into a store, a market or a trading post, give its definition the field. No code changes.

### Definitions added with the wonders (2026-12-31)

Ten buildings that change what happens around them. None has code of its own: each is an entry in the definitions that uses the general abilities listed below, which any other building can use too.

| Building | Cost | Build time | Requires | What it does | Health |
|---|---|---|---|---|---|
| Apiary | 60 wood | 45 min | A farm | 5 honey an hour (food); farms within 3 tiles grow 25% more | 60 |
| Power station | 200 iron, 150 copper, 80 wood | 4 h | Electrification | Industry within 4 tiles works 50% faster, for 2 fuel an hour | 200 |
| Railway station | 250 iron, 150 wood | 3 h | Railways | Convoys are three times as fast between stores that each have one within 3 tiles | 200 |
| Customs house | 120 wood, 60 iron, 20 gold | 2 h | Customs Law | Takes 5% of foreign convoys within 3 tiles | 200 |
| Museum | 200 wood, 80 iron, 40 copper, 40 gold | 4 h | One per player | 40 coins a day for each of up to 30 trophies | 250 |
| Field hospital | 120 wood, 40 iron, 30 copper | 1 h 30 min | Field Medicine | Saves 25% of own soldiers lost within 8 tiles | 150 |
| Scrapyard | 80 wood, 60 iron | 1 h | Salvage | Makes scrap of 50% of all guns and vehicles lost within 10 tiles: 40 iron and 10 copper each | 150 |
| Radio tower | 120 iron, 120 copper | 2 h | Radio | Shows what foreign armies, garrisons and convoys within 12 tiles consist of | 100 |
| Film studio | 200 wood, 60 copper, 30 gold | 3 h | Cinema | Makes inflatable tanks (12.1) | 150 |
| Clock tower | 3,000 wood, 2,000 iron, 1,500 copper, 500 gold | 2 days | Horology; one in the world | Everything of its owner's is 15% faster | 800 |

| Field | Meaning | Section |
|---|---|---|
| `auras` | Raises the production, work speed or convoy speed of own buildings within a radius, or everywhere | 7.6 |
| `upkeep` | Goods it needs every game hour to do its work | 7.6 |
| `limit.perPlayer`, `limit.perWorld` | How many may stand | 7.7 |
| `toll` | A share of the goods of foreign convoys that pass | 8.11 |
| `exhibits` | Holds trophies and earns an income for each | 8.12 |
| `reveals` | What its owner learns about others nearby | 12.7 |
| `recovers` | What it gets back from battles nearby | 14.13 |
| `tags` | Groups of buildings, for auras | 9.7 |

### University

Enables research.

A university produces research points over time.

Players can assign available universities to research projects.

Research unlocks additional building capabilities, production improvements and military unit definitions.

### Bank

Gives access to the commodities market (10.6).

In Milestone 8 it was needed for trading with other players. The owner moved that to the trading post on 2026-12-31.

The bank does not initially need sophisticated financial features.

It can eventually become the foundation for:

- Currency exchange.
- Deposits.
- Loans.
- Credit.
- Shares.
- Financial instruments.

### Factory

Manufactures items and military equipment.

Manufacturing uses configurable recipes:

```text
recipe_id
input_assets
output_assets
production_duration
```

The factory consumes resources when a production job starts.

Outputs are placed in its local inventory when the job completes.

Example initial recipe:

```text
Tank:
    Iron: 100
    Copper: 40
    Gold: 20

Production time: 4 game hours
Output: 1 tank unit
```

### Barracks

Enables:

- Recruitment.
- Military unit storage.
- Army formation.
- Deployment of units into armies.
- Receiving manufactured military units.

### Outpost

Functions primarily as a forward military storage and deployment location.

It allows players to establish military staging areas without requiring another capital.

### Oil Refinery (added by the owner)

Turns crude oil into fuel at a better rate than a factory. It is the first building that works continuously (11.2).

## 7.3 Building destruction

**Changed in Milestone 7 (owner's decision).** Every building can be attacked, damaged, repaired and destroyed. The first version of this section allowed it only for capitals, to keep the military system from becoming a complex siege simulation. That is avoided by having one simple rule for all buildings instead: an army strikes, health goes down, and at zero the building is gone. The rules are in section 16.

All buildings remain tradeable assets.

## 7.4 Building projects (owner's decision, 2026-12-31)

A project is the construction or the repair of one building. Every project in progress occupies a builder. A player has **five builders** (`construction.baseBuilders`) and those housed by their buildings; other projects wait, in the order in which they were ordered.

- **Ordering is never refused for lack of builders.** A queued building is paid for and takes its tile at once, like any other. So a plan cannot fail halfway, and nobody else can take the deposit.
- **The queue has no state of its own.** Later projects never overtake earlier ones, so the start of each is known as soon as it is ordered: when the fifth-last of the unfinished projects ends, for a player with five builders (`nextProjectStart`). Each building stores that start and end, and a queued project is simply one that starts in the future. Nothing has to happen when its turn comes, however late the worker is.
- **When a project ends early,** because its building was destroyed or its repair was interrupted, those still waiting move forward (`rescheduleProjects`). The completion events of the old times are then ignored.
- **Buildings can house more builders** (owner's decision, 2026-12-31). A building definition with `housesBuilders: 1` gives its owner one more, and several such buildings add up (`builderCount`). **No building has it yet.** To use it, add the field to a definition in `apps/shared/src/definitions/buildings.ts`.
  - The building counts from the moment it is finished, and only while it is undamaged, or has `worksWhileDamaged`. This is the rule for every other effect of a building (16.5).
  - Whenever the number changes, because such a building is finished, hit, repaired or destroyed, the waiting projects are planned again (`reassignBuilders`). Projects in progress always go on. After a loss, more projects than builders can therefore be in progress for a while.
- **Free buildings are not projects:** a first or replaced capital stands at once.
- A construction can be cancelled (7.8). Projects cannot be put in another order yet ([register](../backlog.md), G33).
- The builders on the map (17.14) only illustrate this.

## 7.5 People, food and builders' huts (Milestone 8)

The owner asked for farms, for housing that needs food, and for a new builders' hut for every 100 people housed.

- **A house holds up to 50 people** and there is no other housing. Its people are stored on the house itself, so they are lost with it and go with it when it is traded.
- **Once per game hour**, at the same tick as the automatic collection, each house eats 1 food for every 10 people it tries to hold. It eats whatever has the tag `food` (9.7): first from warehouses that supply it (8.9), then from the central inventory, then from the stores of the owner's farms and fisheries, so a player who grows enough need not be there to collect.
- **A fed house gains 10 people** an hour until it is full: five hours from empty to full. **A starving one loses 10** an hour, but never more than the food it did get can feed.
- **The oldest houses eat first.** A shortage empties the newest ones and leaves the others alone, so it shows clearly and recovers predictably.
- **A damaged house takes no newcomers**, but those who live there stay and eat.
- **A builders' hut gives one builder** while the owner has 100 housed people for it: huts in use = `min(huts, floor(people / 100))`, on top of the 5 builders everybody has (7.4). A hut costs a builder to build, like anything else, and can only be ordered when there are people enough for one more.
- **If people leave**, a hut falls idle. Projects already running continue; new ones wait in the queue until a builder is free again.
- A farm produces like a mine (8.2) but needs no deposit. What it grows is described in 8.7.

The numbers are in `GAME_CONFIG.population` (`eats` `#food`, `growthPerHour` 10, `declinePerHour` 10, `peoplePerFood` 10) and the building definitions. Two houses therefore need half of the output of one farm with potatoes, and give the first builders' hut after about five hours. The rules are in `packages/game-engine/src/economy/population.ts`; the food eaten leaves the game through the ledger (`CONSUMPTION`, to the system account `consumption`).

## 7.6 Auras and upkeep (2026-12-31)

A building can help others of the same owner. An aura names a `stat`, a percentage, a radius (`null` for everywhere) and, with `on`, the types or tags of building it is for.

| Stat | What it raises |
|---|---|
| `production` | The rate and the storage of a producing building (8.5) |
| `work_speed` | How fast jobs and recruitment go: 50% more speed is two thirds of the time |
| `convoy_speed` | The speed of convoys, as far as the stores at **both** ends have it (8.10) |

- **Several of the same type do not add up:** the best counts. Different types do. Three apiaries around a farm are therefore wasted, while an apiary and the Clock Tower give 40%.
- **It stops** while its building is damaged, and at once when that is destroyed or changes hands.
- **The speed of a job is fixed when it starts,** like everything else about it.

**An aura is an interval in time**, from the completion of its building to the damage that stops it. Production is worked out from elapsed time (8.5), so the engine cuts that time where an aura begins or ends, exactly as it does for research. Nothing has to be written down when an aura begins or ends, and the result does not depend on when the worker runs.

The one danger is a change that makes the database forget such an interval: a repair, destruction, a new owner, or being supplied again after a gap. Before each of these, `closeSurroundings` writes down what the buildings around it have produced. **Whoever adds another change of that kind must call it too.**

**Upkeep.** A building with `upkeep` works only while it is paid for. The hourly run (8.3) takes what it needs for the hour to come, from the same places as the inputs of a factory (8.8), after collection and before people eat. `supplied_from` and `supplied_until` hold the time paid for without a gap. When there is not enough, the building stops at the end of its hour, its owner is told once, and it tries again every hour. A damaged building uses nothing.

Rules: `buildings/auras.ts` in the engine; `buildings/upkeep.ts` and `buildings/surroundings.ts` on the server.

## 7.7 Limits (2026-12-31)

`limit.perPlayer` and `limit.perWorld` say how many of a building may stand, counting those under construction. Refusal: `LIMIT_REACHED`.

- **When only one can stand in the world, everybody is told** where it is when its construction begins and when it is complete (`world.announcement`). That makes a race of it, and then a target.
- It counts from the first day of construction, so whoever begins first has it. The others can still destroy it and build their own.
- Requests to build are handled one at a time per world, so two players cannot both get the last one.

## 7.8 Cancelling and taking down (2027-01-02, owner's request)

An owner can be rid of a building. Both are instant once confirmed, and neither can be undone.

| | Applies to | Gives back |
|---|---|---|
| **Cancel** | A construction, in progress or waiting for a builder | Everything that was paid for it |
| **Take down** | A finished building, damaged or not | 25% of the materials that were paid for it, rounded down for each, and 100 to 1000 scrap |

- **What was paid is written down** on the building (`paid_cost`), because the price of the next building changes (7.2). Buildings from before this count as bought at the list price; their first capital and other free ones count as free. **A free building gives back no materials**, only scrap: otherwise a lost and replaced capital would make materials out of nothing.
- **The numbers are data** (`salvage` in the game configuration): `refundPercent`, and `yields`, an amount between `min` and `max` of any assets. A definition can replace either with `construction.salvage`, so a building can leave more behind, less, or something else. Coins in a cost are returned by cancelling but not by taking down.
- **Scrap** is a new item. Nothing uses it yet. (The scrapyard's "scrap" of 14.13 is iron and copper.)
- **Where it goes back.** Materials go to the store the player pays from, if one is chosen, then the main inventory, then warehouses, the nearest to the building first. If it does not all fit, nothing happens (`NO_ROOM`). Coins are deposited like any refund (9.8), above the limit if need be. Which store or account paid is not looked at (owner's decision).
- **Empty it first.** A building with units in it (`UNITS_INSIDE`), or a store with goods in it (`NOT_EMPTY`), is refused, so nothing is thrown away by a click. What other buildings hold that they have made, and trophies, goes with the refund.
- **Not under attack** (`UNDER_SIEGE`). Otherwise it could be taken down in front of an army.
- Open offers that involve it are void, its trade orders end, and a repair in progress is cancelled and refunded first. Production and income up to that moment are collected. Then it is treated like a destroyed building: its links end, people in it are gone, builders are reassigned. It is marked `dismantled`, so that taking down the last capital does not earn a free one (7.2).
- A cancelled wonder that only one player in the world can have is announced, as its beginning was (7.7).

Rules: `buildings/salvage.ts`; server: `buildings/removal.ts`. The journal records `CONSTRUCTION_CANCELLED` and `DISMANTLED`.

# 8. Production, inventory and resource collection

## 8.1 Inventory architecture

Use separate asset accounts for:

- Each player.
- Each building.
- Each army.
- Trade escrow.
- Each convoy (8.10), and the market of each world (10.6).
- Money: one or more for each player (9.8). Coins are never in any of the others, except in the escrow of an offer.

A building's inventory is independent of the player's central inventory.

The player's central inventory represents their accessible assets, rather than a physical warehouse at a particular coordinate.

**Since the logistics overhaul** it is called the *main inventory* in the game, and is reached through any of the player's capitals. Warehouses (8.9) hold goods at a place, beside it. Since 2027-01-01 it takes at most 20,000 of each item (8.13).

## 8.2 Storage capacity

Buildings have a maximum inventory capacity.

The default capacity should equal approximately 12 hours of normal production.

For example:

```text
Production: 10 iron/hour
Storage capacity: 120 iron
```

When the building reaches capacity, further production is discarded.

The building must be emptied before production can accumulate again.

Capacity is configurable per building and asset type.

## 8.3 Automatic collection

Goods move by themselves only from a building to a **store that is known for it** (owner's decision, 2027-01-02). That is:

1. the store that its owner chose for it, and no other (8.14), or else
2. the warehouses of its owner that collect and have it within their radius, the nearest first (8.9).

**A building without such a store is left alone.** Its goods wait in it, and it stops when it is full. Its card says so.

**Capitals do not collect.** Until 2027-01-02 they brought everything within 6 tiles to the main inventory. That was a stand-in until there were warehouses, links and convoys. It also worked against them: the main inventory is safe from raids and can be reached from every capital, so goods that arrived there for free made stores and supply lines pointless.

**How it runs.** It takes place **once per game hour**, on the hour (`autoCollectionIntervalMinutes` in `GAME_CONFIG`).

- It is one repeating timer per world (19.2), which stores when it is due next, so it follows game speed and pausing.
- It looks at every finished building that makes goods, finds its stores (`deliveryStores` in `economy/logistics.ts`), and fills them in order (`distribute`). Each player gets one ledger transaction per run, however many buildings were collected.
- Because collection is hourly and storage holds 12 hours, buildings with a store that has room never fill up. Others do, which is the incentive to build stores.
- **What fits nowhere stays in the building**, as if nobody collected from it.
- **A damaged store takes nothing** until it is repaired.
- **It stops 12 real hours after the player has left** (`offlineCollectionHours`; owner's decision, 2026-12-31, on the real clock since 2027-01-01, 5.6). A last collection takes place exactly then, by the timer `OFFLINE_COLLECTION`. If they return before it, there is none. After that buildings fill up; at speed 1 a player who is away therefore finds at most 24 hours of goods, 12 collected and 12 in store. It resumes with the first hourly run after they return. In a fast world the 12 real hours cover many more game hours of collecting (720 at speed 60).
- **"Away" means without any open connection.** An open browser tab counts as present. `player_absences` has a row, with the real time of leaving, only while a player is away. When the API starts, it counts everyone without a connection as leaving at that moment.
- **Income (8.6) is not affected,** because it is not collected from anywhere. Capitals still pay it into the main inventory.
- **Units are never collected**, automatically or by hand (Milestone 4). They stay in the building that made them until they are moved to a garrison (12.2). Manufactured goods such as fuel are collected like any resource.

## 8.4 Manual collection

There are two ways. Both work at any distance, and there is no travel cost yet.

- **Collect one building**, optionally only some of its contents. It always brings the goods to the main inventory, even if the building has a store: whoever presses it wants them now.
- **Collect all** (2027-01-02) does at once, for all buildings of the player, what the hourly collection does (8.3). The goods of buildings **without a store** go to the main inventory. Where the capitals are makes no difference.
  - A building whose store is full has a store all the same, so the rest waits in it. Otherwise the button would flood the main inventory with what a limit keeps out (8.9).
  - A damaged store does not count, because nothing can go in. Unlike the hourly collection, somebody is there and asks for the goods.
  - It only moves goods. The rest of the hourly run, such as upkeep, food and waste, is paid by the hour and does not happen again.

The response tells the two places apart: `collected` and `leftBehind` for the main inventory, `delivered` and `undelivered` for stores. What there is no room for stays where it is (8.13).

## 8.5 Production calculations

Production should use elapsed game time, not continuous updates.

Example:

```text
Production rate: 10 iron/hour
Last calculation: 10:00
Current game time: 13:30

Production accrued: 35 iron
```

The server calculates production when:

- A player inspects a building.
- A building inventory is collected.
- A worker processes automatic collection.
- A building changes ownership.
- An administrative operation requires its current state.

For buildings with capped storage, calculate:

```text
new_inventory =
    min(storage_capacity,
        previous_inventory + accrued_production)
```

Update the production timestamp in the same transaction.

**Implementation (Milestone 3).** `accrueProduction` in the engine is the only place production is calculated.

- **Whole units only.** The fraction of a unit in progress is kept as *time*: `last_production_at` advances only by the time the whole units took. Collecting often therefore loses nothing and gains nothing.
- **Exact arithmetic.** Rates are held in thousandths of a unit per hour and multiplied as big integers, never as floating-point numbers.
- **Full storage discards** the excess and moves the timestamp to now, so a full building does not bank hidden production.
- **Looking never writes.** Inspecting a building calculates its contents on the fly. Only collection writes to the ledger, so the journal records real movements rather than page views. This differs from the list above, where inspection also updates the stored state.
- Production starts at the game time construction was *due* to finish, even if the worker processes it late.
- **Research bonuses (Milestone 4)** raise both rate and storage. Bonuses for the same resource are added together (25% + 25% = 50%). `produce` splits the elapsed time at each research completion, so a bonus never applies to hours before it was earned, however late the building is collected.
- **Damaged buildings (Milestone 7)** produce until the moment of the first hit and not after it. `workedUntil` in the engine is the one place that decides how long a building has worked; production and jobs use it too. Nothing needs to be written when the damage happens. See 16.5.

## 8.6 Income without production

A building definition can have an `incomePerDay`: assets that a finished building supplies by itself. Only the capital has one (7.2).

- **Per game day**, so it follows game speed and pausing like everything else.
- **Straight to the player's account.** Production waits in a building until it is collected; income does not. A player who is away for a week still receives it. What the main inventory has no room for is lost (8.13; owner's decision).
- **Paid by the hourly collection run** (8.3), as one ledger transaction of type `INCOME` per player, from the `production` system account.
- **Whole units, nothing lost.** `incomeBetween` in the engine takes the difference between what is due since the building was finished and what was due at the last payment (`last_production_at`). The total is therefore the same however often, or late, it is paid.
- **Damage does not stop it** (16.5): a player with nothing left must be able to pay for repairs.

## 8.7 Crops, animals and fish (2026-12-31)

**A farm grows one crop at a time**, chosen by its owner and changed at any time: potatoes (the first choice of every farm), wheat or corn, 20 an hour. What it had grown before stays in its store.

- The choices are the entries of `production.baseRatePerHour`. A building with a deposit takes what the deposit has; one without lets the owner choose, if there is more than one.
- **Every three calendar months** after it was finished, a farm also yields 200 sunflowers, whatever it grows. They do not count towards the 12 hours of storage, so they are never lost to a full store.
- A farm that is damaged at the time of a harvest misses it.

**Animals are recipes** (11.2) that repeat until they are stopped. `#animal_feed` is anything with that tag (9.7): wheat or corn.

| Recipe | Made at | Inputs | Output | Time |
|---|---|---|---|---|
| Eggs | Chicken farm | 10 animal feed | 20 eggs | 1 h |
| Baby chickens | Chicken farm | 5 eggs, 2 animal feed | 5 chicks | 1 h |
| Chicken | Chicken farm | 5 chicks, 10 animal feed | 50 chicken | 2 h |
| Steak | Cow farm | 20 animal feed | 50 steak | 2 h |

Feed becomes at least twice as much food, which is what makes the detour worth it. Baby chickens are not food.

**Fisheries** stand on water and catch 15 fish an hour. They are the first building that needs water.

**Rations** are the old resource `food`, which farms grew before they had crops. Nothing makes them any more. The id stays, because the ledger's history refers to it; existing stocks are eaten first.

## 8.8 Where goods are taken from (2026-12-31)

| Who needs something | Takes it from |
|---|---|
| Construction, repairs, research | *Automatic*: the store that holds the most goods, then the next. Or only the store the player chose |
| Jobs, houses, guns, armies beside a building | Warehouses around the building that are set to supply, the nearest first, then the main inventory. If a job, house or upkeep has a store to draw from: that one and no other (8.14) |
| Trade offers and the market | The one store the player chooses |
| Anything that costs coins | *Automatic*: the fullest account, then the next. Or only the account the player chose (9.8) |

`drawFrom` in `economy/needs.ts` is the one place that decides this. A need can be met from several stores, and by several goods if it names a tag (9.7): the goods are used in the order in which they are defined, not the cheapest or the most plentiful.

**Automatic or chosen (2027-01-01).** For the first row, the stores are the main inventory and every finished warehouse, wherever it is. The choice is remembered by the server (18.15) and holds for all three kinds of order, on every device.

- **Automatic** is the default, so that nobody's own goods are locked away: what warehouses collect never reaches the main inventory by itself. "The most" counts all goods in a store, not only those that are needed: whoever pays sees at a glance which store that is. What the fullest store lacks comes from the next, good by good.
- **A recovery centre never pays** (8.16), and cannot be chosen.
- **A chosen store** pays alone. If it has too little, the order is refused, whatever the others hold.
- If the chosen store is destroyed or sold, the choice is automatic again.
- Market orders and trade offers still name one store each. Goods of an offer have to come back to somewhere, and a sale out of many stores would hide where they went.

`payForOrder` in `apps/server/src/logistics/sources.ts` applies the choice; `fullestFirst` in `economy/needs.ts` is the order.

**Buying what is missing (2027-01-02, owner's request).** When construction or research cannot be paid for and everything that is lacking is a commodity (10.6), the server answers `CAN_BUY_MATERIALS` with the goods, their price and the tax. The player is asked, and the client sends the order again with `buy: { maxCoins }`. The price cannot rise unnoticed: if it is above `maxCoins` by then, the player is asked again.

- The purchase is an ordinary market order in the ledger (`MARKET_PURCHASE`, with its tax), so it moves the price and the history shows it. The construction or research is paid in the same turn, so it all happens or none of it does. The goods pass through the main inventory and are used at once, whether or not there is room there, and even if another store is the chosen one.
- It takes what the market takes: a working bank, enough stock, and coins in hand for the goods as well as for any coins in the cost. Otherwise the refusal says which is missing.
- Repairs and other costs are not offered this.

**How stores and accounts are picked (reviewed 2027-01-02).** Where the player does not name one, these are the rules in force.

| Case | Order |
|---|---|
| Paying coins, by the player's order | The chosen account only. *Automatic*: the fullest that is not frozen, then the next |
| Paying coins, by a building working by itself (upkeep) | The same. With a frozen chosen account it finds nothing and goes unpaid, where an order would be refused |
| The server tariff | The fullest first, frozen ones too |
| Receiving coins (sales, trades, refunds, change) | The paying account, then the own, then banks, oldest first. A trade remembers the account its coins came from, and prefers it |
| Goods for construction, repairs, research | The chosen store only. *Automatic*: the store holding the most, then the next |
| Goods for jobs, upkeep, houses, guns, armies | The store a building draws from, if set; else supplying warehouses, nearest first, then the main inventory |
| Goods of a sell order of a trading post | All of it from the first store of the row above that has enough |
| Goods that come back from cancelling or taking down a building | The chosen store, then the main inventory, then warehouses, nearest first; refused if it does not fit |
| Goods that come back from a cancelled repair or offer | The main inventory, or the store they came from, **even above the limit** (8.13) |
| Market sale, by hand | The store the player picks; the list offers only stores that hold the commodity, and *Largest store* by default |

The two rows of refunds differ: taking down respects the limit of the main inventory, a cancelled repair does not. They could be made the same ([register](../backlog.md), G54).

## 8.9 Warehouses (2026-12-31)

**Three sizes (2027-01-01).** The storage hut and the warehouse can collect and supply. The **fulfillment centre** is for bulk: it does neither, so goods only come and go by hand or by convoy, usually from smaller stores. Each type says in its definition whether it `collects` and `supplies` (7.2). The rules check this and not only the switches, so a switch left on from before a definition changed does nothing.

A warehouse holds up to **100,000 things** (a hut 10,000, a fulfillment centre 10 million): resources, items and trophies, each counting as one. Units are not goods and stay in garrisons (12.2). The owner can give it a name.

Two switches, both off at first, for those that have them:

- **Collect.** At the hourly collection (8.3) it takes what is in the owner's buildings within its radius (warehouse 5 tiles, hut 3), unless they deliver to another store (8.14). The 12 hours after the player has left apply to it as well.
- **Supply.** Buildings within the same radius use what is in it: food for houses, inputs for recipes, shells for bunkers. Armies load their supplies from it too, if they or the garrison they stand beside are within it (14.9).

**Supplying is drawing, not pushing.** Goods stay in the warehouse until the moment they are used. Nothing has to be stocked twice, and nothing gets stuck in a building. What a building needs follows from its definition, so new buildings are supplied without new code.

- **Moving goods by hand** between the main inventory and a warehouse is instant, but only within 6 tiles of a capital (`inventoryRadius`). Anywhere else it takes a convoy; otherwise the main inventory would be a free convoy to everywhere.
- **Limits for single items (2027-01-02, owner's request).** The owner can set how much of an item a store takes, so that one overproduced good does not fill it. The limit counts what is there and what is on its way. It holds for everything that brings goods: by hand, by convoy and by itself. Nothing is taken away when a limit is set below what is there. A producer whose goods are refused fills up and stops, which is the purpose. A keep has no limits, because what arrives there is loot. They are in `buildings.item_limits`.
- **A full store shows the alert of a full producer** on the map and in the list of buildings (17.10).
- **Room is reserved** for convoys on their way to it. Goods that come back, such as from a cancelled offer, are let in even without room: nothing is lost to a full warehouse.
- **Damage** stops both switches until it is repaired. Its goods can still be used and moved.
- **Destroying it** works like any building (16.7): half of the goods go to the destroyer and the rest is lost. This is the risk of keeping everything in one place.
- When it is traded, its contents go with it and both switches are turned off.
- The circle on the map is shown only while the warehouse is selected (owner's decision).

Rules: `economy/storage.ts`; server: `apps/server/src/logistics/`.

## 8.10 Convoys (2026-12-31)

Goods travel between **stores**: warehouses, and capitals, which stand for the main inventory. Nobody builds or owns a convoy as a unit. One appears when goods are sent, by a player or by a trade (10.5), and disappears when it arrives.

- **It goes by land at 6 tiles an hour**, round water and mountains (12.8), faster than infantry and slower than cavalry. Railways add 10%, and railway stations at both ends make it three times as fast (7.6). The speed is fixed when it leaves. Research makes convoys faster too (11.1).
- **A player can have 10 convoys**; Dispatch Offices and Freight Network add 5 and 10 (`convoyLimit`, 11.1). Every schedule counts as one, whether its convoy is on the way or not, and also while it is paused (8.15). Every other convoy counts while it travels. Deliveries of trades and plunder do not count.
- **It cannot be recalled or redirected** by its owner. If its store is destroyed or changes hands, it turns to the owner's nearest other store. Without any, the goods reach the main inventory at once.
- **Everybody sees convoys** and how much each carries. What it carries and what it is for is known to its owner only.

**Raids.** An army can be sent after one convoy, and cuts it off where their ways meet. Or it can be told to raid every foreign convoy that comes within 1 tile, which turns an army at a crossroads into a toll gate.

- It takes **20 goods per unit** from the convoy. The rest travels on, and nobody can raid that convoy for the next 30 minutes.
- **The plunder becomes a convoy** to the raider's nearest store, and can be raided in turn after the same pause. A raider with a keep gets them there instead, however far it is (8.13). A raider without any store gets the goods in the main inventory at once, as far as they fit.
- **Trophies cannot be plundered.**
- **Any army nearby protects.** An army of the owner that comes within 2 tiles of the raider fights it by the ordinary rules (13), and armies in battle do not raid.
- Raiding gives up a truce (15.1), like attacking a building does.
- The other party of a trade leaves its delivery alone (10.5).

**Escorts (2027-01-02, owner's request).** An army can be attached to one convoy, and a convoy can have several.

- **Two ways to begin.** When goods are sent, an own army that stands idle beside the store (within the interaction range) can leave with them. Or an army is sent after a convoy that is already on the road, and joins it where their ways meet.
- **They travel together, at the speed of the slower one.** Otherwise the escort of a fast convoy would protect nothing. If the army is not beside the convoy yet, the convoy does not wait for it.
- **Whoever wants the goods has to beat the escort first.** It is always within 2 tiles, so the rule above is enough, and there is no second kind of battle. During the battle the convoy travels on at its own speed. If the escort wins, it catches up; if it loses or retreats, the convoy is alone.
- The escort stays where the convoy arrives. Any other order takes it away from the convoy.

**Convoys are part of the military simulation** (`military/convoys.ts`, 13.2), because raids, arrivals and battles must happen in the right order, however late the worker is. The goods are in an asset account of the convoy, so the ledger always says where they are.

All numbers are in `GAME_CONFIG.convoy`.

## 8.11 Tolls (2026-12-31)

A building with a `toll` keeps a share of every good that a foreign convoy carries when it comes within the radius. The Customs House takes 5% within 3 tiles, rounded down for each good, so small loads pass free.

- **Each player takes one toll from a convoy**, at the first of their buildings that it passes. A row of customs houses gains nothing, but those of several players do add up. The convoy remembers whom it has paid (`tolled_by`).
- **Trophies are not taxed**, and neither are deliveries between the two parties of a trade.
- The goods stay in the building until they are collected, like production (8.3, 8.4). They are recorded as `TOLL`.
- It works without an army and does no harm to peace: no truce is broken and no battle begins. The remedy is another route, or a siege.
- Tolls are part of the military simulation, in order with raids and arrivals. At the same moment a toll comes before a raid.

## 8.12 Exhibitions (2026-12-31)

A building with `exhibits` holds trophies (14.7) and earns `incomePerDayEach` for each: in a Museum 40 coins a day, for up to 30 of them.

- **The income** is paid hourly into the player's accounts (9.8), for the trophies that are there at the time. Damage stops it.
- **Trophies are brought and taken by hand** while a capital reaches the museum, as with a warehouse (8.9). It takes no goods, and convoys do not go there.
- **Whoever destroys it takes them all.** Trophies in a warehouse go back to their owner, but on display they are what the attacker has come for. This is the price of the income, and the first way for a trophy to change hands by force.
- One per player, so that the risk cannot be spread.

## 8.13 The limit of the main inventory, and the keep (2027-01-01)

**The main inventory takes at most 20,000 of each item** (`mainInventoryLimit` in `GAME_CONFIG`; owner's decision). It can be reached from every capital and nobody can raid it, so without a limit there was no reason to build stores or to defend them.

- **Each item has its own limit.** A full stock of iron does not stop wood. Units and trophies do not count, and coins are in banks (9.8).
- **Nothing is taken away.** Who has more keeps it, and can spend, sell and ship it. No more of that item comes in until there is less than the limit.
- **Room is kept** for what is on its way to any of the player's capitals, as for a warehouse (8.9).

What happens when something arrives that does not fit:

| How it arrives | What happens |
|---|---|
| Collection by hand (8.4) | What fits is taken. The rest stays in the building |
| Income of a capital (8.6) | The rest is lost |
| Out of a warehouse by hand, by convoy, from the market | Refused as a whole (`INVENTORY_FULL`) |
| A trade (10.5) | Refused when the seller makes the offer or the buyer accepts it. If the seller has no room any more, the buyer is told so (`PARTNER_INVENTORY_FULL`) |
| Loot and plunder | Into a keep; see below |
| Back from a cancelled offer, project or repair; a convoy whose store is gone | Let in, even above the limit. It was the player's already, and nothing should be lost by changing one's mind |
| The start of a player; a gift of an administrator | Let in |

The difference between "the rest stays" and "refused" is whether somebody is there to choose again. An order that is carried out by half surprises; a collection that takes nothing because one item is full would be useless.

**The keep holds what was taken from others**, up to 1,000,000 things.

- **Loot goes there by itself:** the goods from a building that its owner destroyed (16.7), and plunder from convoys (8.10). The closest keep comes first, then the next, and then the main inventory as far as it has room. **The rest is lost**, and the message about the attack says how much.
- **Nobody can put anything in**, by hand, by convoy, by trade or from the market (`LOOT_ONLY`), and it does not collect. Otherwise it would be a cheaper warehouse.
- **Everything can go out:** by hand near a capital, by convoy, into a sale, an offer or a payment (8.8).
- Plunder still travels, and heads for a keep even if another store is nearer. Without a keep it goes to the nearest store as before, a warehouse included.
- A damaged keep still takes loot. Destroying one works like any store: half of what is in it is loot again.

**In the code.** The room of a store is one of two kinds (`Room` in `economy/storage.ts`): so many things of any kind, or so many of each. `distribute` fills a list of stores in order and says what is left; where only a part fits, items go by their ids, so that the same collection comes out the same after a crash (4.4); collection, income and loot all use it, and differ only in what they do with the rest. The server finds the room in `logistics/space.ts`, refuses in `requireRoom` (`logistics/stock.ts`) and stores loot in `logistics/loot.ts`.

## 8.14 Links to stores (transition plan stage 6, 2027-01-02)

A building can name one store that it **delivers to** and one that it **draws from**. The two are independent. Without them everything works as before (8.3, 8.8).

- **Who can have one.** Delivering: whatever makes goods that are collected. Drawing: whatever uses goods, for recipes, people or upkeep, such as factories and houses (`canLink`). Guns cannot: they load in the military simulation, which looks for shells in supplying warehouses and the main inventory (8.8).
- **Which stores.** The player's own finished storage buildings within 10 tiles (`storeLinkRange`). This is further than any warehouse reaches by itself, because it is a deliberate choice, but still a distance: longer ways are for convoys. A store needs no `collects` or `supplies` of its own, so the fulfillment centre and the recovery centre can be linked.
  - A keep takes no deliveries (8.13). Nothing is drawn from a recovery centre.
  - The main inventory cannot be named. Goods only get there by hand (8.4, 8.9) or by convoy.
- **A link wins, alone.** No other warehouse takes the goods or helps out. A chain that quietly fell back to something else would be hard to understand and to rely on.
- **Delivering** is part of the hourly collection (8.3), with the same 12 hours after the player has left. Collecting one building by hand still brings its goods to the main inventory, and *Collect all* delivers at once (8.4).
- **Drawing** happens at the moment of use, as with a supplying warehouse (8.9). Coins still come from the accounts (9.8).

| The store is | What happens |
|---|---|
| Full, or at its limit for the item | What fits is delivered. The rest waits in the producer, which stops when it is full itself |
| Damaged | Nothing goes in or out until it is repaired. The building waits |
| Destroyed, sold or traded | The link is removed, and the owner is told how many buildings it concerned. They are automatic again |

A building that is sold loses its own links.

Columns: `buildings.deliver_to_id` and `draw_from_id`. Rules: `economy/logistics.ts`; server: `logistics/links.ts`.

## 8.15 Convoy schedules (transition plan stage 6, 2027-01-02)

A schedule sends a convoy from one store to another again and again. Together with links (8.14) it lets a supply chain run from mine to warehouse to factory without anyone touching it.

- **Only between stores for 100,000 goods or more** (`convoy.scheduleMinCapacity`; owner's decision). Capitals do not count, and neither do storage huts. Nothing goes to a keep. A recovery centre can be at either end.
- **For each item: how much, and how much to leave behind.** Each time the convoy takes the smallest of the amount, what is there above the minimum, and what there is room for. A part of the load is enough to leave.
- **How often:** every hour to every 30 days, in game time. The first leaves at once. Changing a schedule does not move its next departure.
- **One convoy at a time.** While the last one is on the road, a departure is skipped. Otherwise a short interval would be a way around the limit.
- **It counts as one convoy of the limit for as long as it exists** (8.10; owner's decision), paused or not. So nobody has more than 10 without research. A convoy that is still on the road when its schedule is deleted counts by itself until it arrives.

**If it cannot leave,** the departure is skipped and tried again at the next one. The reason is kept as `last_outcome` and shown with the schedule, without a notification, because it may happen every hour: nothing to send, no room, one of the stores damaged, the last one still on the road, the escort not there, or no way over land (12.8).

**If one of the stores is destroyed or changes hands,** the schedule ends and the player is told. A convoy on the road finds another store (8.10).

**Escorts work for schedules too.** One army is assigned, to one schedule at most. It leaves with each convoy, and walks back after it arrives. If it is not back in time, the departure is skipped, because the player has decided that these goods do not travel alone. An army that stands idle elsewhere when a convoy is due is called back. Orders of the player always come first. If the army is lost, the schedule goes on without one, and the player is told.

- Practical consequence: the interval must leave time for the way there and back.

It is a timer of the world (`CONVOY_SCHEDULE`, 19.2), after the hourly collection of the same moment, so that it takes along what was just brought. Scheduled convoys arrive without a notification.

Rules: `scheduledLoad` and `canSchedule` in `economy/logistics.ts`; server: `logistics/schedules.ts`.

## 8.16 The resource recovery centre (2027-01-02, owner's request)

A tip for 1,000,000 goods. What is sent there is destroyed, 1,000 things an hour. Each has a 10% chance to return a coin. Both numbers are in `recycles` of the definition (7.2).

- **A way out for overproduction.** It is filled like any store: by hand near a capital, by convoy, on a schedule, or by a building that delivers to it.
- **What is in it is waste.** It pays for nothing, supplies nothing and does not count in the total of the player's goods. Until it is destroyed, it can be taken out by hand or by convoy.
- **Trophies are refused.** They cannot be replaced.
- **Damage** stops it until it is repaired. It works on while the player is away, since it only takes.
- **The coins** go to the player's accounts as far as there is room (9.8).

**How it works.** It is part of the hourly collection, not a timer of its own. So it is saved with the routine work (4.4) and costs one transaction per centre and hour (`RECYCLING`). Routine work must give the same result if it happens again after a crash, so the luck is not drawn freely: it follows from the building and the hour (`economy/recycling.ts`). Goods go in the order of their definitions, and only what is destroyed earns coins.

# 9. Asset and ownership system

This is one of the most important parts of the project.

The MVP should establish an asset model that can eventually accommodate abstract financial instruments.

Avoid implementing separate, unrelated ownership systems for resources, buildings and military assets.

## 9.1 Asset classification

There are two primary asset categories.

### Fungible assets

Assets where individual units are interchangeable.

Examples:

- Iron.
- Copper.
- Gold.
- Wood.
- Infantry units.
- Tank units.
- Manufactured consumables.

These are stored as quantities in asset accounts.

### Non-fungible assets

Assets with individual identities.

Examples:

- Buildings.
- Unique equipment.
- Special items.
- Potentially individual vehicles.

These have unique asset instances and identifiers.

**Trophies** (14.7) are the first unique items that are not buildings. What makes one unique is stored in `asset_instances.instance_properties`, written once when it is created. The kinds are definitions (`apps/shared/src/definitions/trophies.ts`), and their ids share one namespace with all other assets. They follow the same path as any unique asset: created in a system account, then moved to the player by a balanced ledger transaction. Trading them will need nothing new.

## 9.2 Generic asset definitions

Every asset type should have a definition.

Suggested fields:

```text
asset_definition_id
code
name
category
asset_class
is_tradeable
is_stackable
properties
```

The properties field should support structured JSON data.

For example, an iron resource definition does not require individual instances, whereas a capital does.

## 9.3 Asset accounts

Use a generic ownership/account abstraction.

Suggested account types:

```text
PLAYER
BUILDING
ARMY
ESCROW
CONVOY
MARKET
SYSTEM
```

Assets are associated with an account rather than directly with a player.

This is particularly useful for building inventories and army compositions.

A player can control multiple buildings, each of which has its own account.

An army has its own account containing its unit composition.

## 9.4 Ownership records

Implement:

- Fungible asset balances.
- Unique asset instances.
- Account ownership.
- Historical asset transfers.

For fungible assets, quantities should use appropriate fixed-precision numeric or integer representations, rather than floating-point arithmetic.

## 9.5 Transaction ledger

All economic transfers must be recorded.

Suggested transaction structure:

```text
asset_transactions
    id
    transaction_type
    reference_id
    actor_player_id
    description
    created_at
```

And associated journal entries:

```text
asset_journal_entries
    id
    transaction_id
    account_id
    asset_definition_id
    quantity_delta
    unique_asset_instance_id
```

For fungible assets, each transfer should produce equal and opposite balance changes.

For unique assets, ownership changes should be recorded as an auditable transfer.

The ledger should be immutable during normal gameplay.

If an administrative correction is necessary, record a new adjustment transaction rather than deleting history.

**Implementation (Milestone 3).** `apps/server/src/assets/ledger.ts` is the only code that changes balances or ownership, or writes down that they changed.

**What is written down (transition plan stage 5b, 2027-01-01).** Every movement goes through the same function and has to balance. How much is kept of it depends on what moved:

| What | Kept | For how long |
|---|---|---|
| Coins, trophies, buildings | A journal entry for every movement | For ever |
| Goods and units, when something happened (a trade, a convoy, a building, a battle) | What it changed in each player's main inventory (`goods_movements`) | 30 real days |
| All goods and units | Totals: what each player gained and lost on a real day (UTC), by type of transaction (`goods_flows`) | For ever |

- **Why:** a permanent journal of goods was 92% of the database, three quarters of it from automatic collection, and nobody read it. What prevents that something is spent twice is the turn and the check of the balance, not the journal.
- **A total counts what a player has, wherever it is:** in stores, buildings, armies, convoys and offers. Moving goods between your own places is neither a gain nor a loss. What belongs to nobody, such as goods waiting at the market, is counted under the world itself.
- **Ownership of a building** moves what is in it without a movement. The totals of players do not show that, and the audit does not need it, because it adds up all owners.
- **Routine is not an event:** collection, production, food, supplies, income, and jobs that start by themselves are only in the totals.
- **Players read both** in the History tab: Events (without the hourly income) and By day, for the last 30 days, coins included.
- **Before the migration** (`0035`) the totals were worked out from the whole journal, so they go back to the beginning of the world.

- **Balanced double entry.** For every asset, the entries of a transaction sum to zero, for unique assets as well as fungible ones. The engine's `validateJournal` checks this before anything is written.
- **System accounts are the other side** of creation and consumption: `production` (output), `construction` (materials spent and buildings created), `grants` (starting resources), `admin` (corrections), since Milestone 4 `manufacturing` (job inputs and outputs) and `research` (project costs), and since Milestone 6 `battle` (units lost in battle, and since Milestone 7 destroyed buildings with what was lost in them). They exist only in the journal and have no balance row. That lets the database enforce `quantity >= 0` on every balance without exceptions.
- **Overspending is impossible.** A debit is checked against the balance in memory (4.4), and turns never overlap, so two purchases cannot spend the same resources. The second gets 409 `INSUFFICIENT_ASSETS`, and its whole turn is taken back. The database refuses negative balances as well.
- **Append-only.** Database triggers reject updates and deletes on journal entries, and updates of transactions, even from SQL tools. A transaction can only be deleted when it has no entries, which happens after 30 days if it was about goods only.
- **Ownership of a building** is the account holding its asset instance. A building's inventory account has no owner of its own; it belongs to whoever owns the building. Selling a building will therefore move its contents with it, with no extra work.
- **Transaction types so far:** `GRANT`, `CONSTRUCTION`, `FOUNDING`, `COLLECTION`, `ADMIN_ADJUSTMENT`; since Milestone 4 also `RESEARCH_STARTED`, `JOB_STARTED`, `JOB_COMPLETED` and `UNIT_TRANSFER`; since Milestone 5 `ARMY_DEPLOYED` and `ARMY_UNITS_MOVED`; since Milestone 6 `BATTLE_LOSSES`, `INCOME` (8.6) and `TROPHY` (14.7); since Milestone 7 `REPAIR` and `BUILDING_DESTROYED` (16); since then `REPAIR_CANCELLED` and `PRODUCTION` (what a building had made before it was damaged, written down when it is repaired); since the logistics overhaul `STOCK_MOVED`, `CONVOY_SENT`, `CONVOY_ARRIVED`, `CONVOY_RAIDED`, `MARKET_SALE` and `MARKET_PURCHASE`, with the system account `mint`, where coins come from and go to (10.6).
- **Audit:** `pnpm ledger:verify` recomputes the balance of every account of coins, and every owner, from the journal. For goods it adds up everything that exists in a world, item by item, and compares it with everything gained less everything lost. That finds goods that appeared or vanished, but not goods that went to the wrong place; the comparison of memory and database (4.4) and the tests cover that. It also checks that destroyed buildings hold nothing. The integration tests run the same check after every scenario.
- **Asset definitions** are written in code and synced to `asset_definitions` when the API or worker starts. Definitions removed from code are marked retired, never deleted, because history refers to them. Resources, items, units and buildings share one id space.
- **Player accounts open on first use**, not at registration, which also covers players who registered before Milestone 3.

## 9.6 Future financial instruments

The generic asset definition must not assume every asset represents a physical resource.

Future examples include:

- Company shares.
- Debt obligations.
- Bonds.
- Contracts.
- Derivatives.
- Ownership rights.
- Financial claims against other players.

Do not implement these instruments in the MVP.

However, avoid hardcoding assumptions such as:

- Every asset must be physically stored in a building.
- Every asset must have a production rate.
- Every asset must be a resource.
- Every asset must have a simple quantity.

The MVP only needs fungible and non-fungible asset handling. More sophisticated instrument-specific rules should be separate future modules.

## 9.7 Tags (2026-12-31)

A tag is a category of goods, so that several can satisfy the same need. Tags are listed in `definitions/tags.ts`, and a resource or item names those it has.

| Tag | Goods |
|---|---|
| `food` | Rations, potatoes, fish, eggs, chicken, steak, honey |
| `animal_feed` | Wheat, corn |

- **Wherever goods are asked for**, a tag can be written instead of an asset id, with a `#` in front: `{ '#animal_feed': 10 }`. That covers the inputs of recipes and what people eat. Only needs can be tags; what is made, moved or traded is always a definite asset.
- **Any mixture will do**, taken in the order of 8.8. Needs for a definite asset are met before tags, so that `#food` does not take eggs that the same recipe asks for by name.
- **Checked at start-up:** unknown tags, tags that nothing has, and recipes that make a tag are refused.
- **Types of building can have tags too:** `agriculture` (farm) and `industry` (factory, refinery, film studio). Auras use them (7.6), but nothing can ask for a building as a good.
- To add a kind of food, give it `tags: ['food']`. People eat it, houses are supplied with it, and the menus list it.

Rules: `economy/needs.ts`.

## 9.8 Money and accounts (transition plan stage 2, 2027-01-01)

Coins are money, not goods: they lie in accounts, never in a store, a building or a convoy. They are still an asset in the ledger (9.5), of the category `currency`, so every movement is recorded and audited. Names and limits are in `GAME_CONFIG.money`.

| Account | Limit | Can be raided |
|---|---|---|
| Own account: every player has one, tied to no building | 250,000 | No |
| One in each finished bank that the player owns | 10,000,000 | Yes (16.7) |

**Paying.** The player chooses on any screen what everything that costs coins is paid from. The server remembers the choice, so commands do not name an account and all devices agree.

- **One account**, the *paying account*. Without enough in it the command is refused, whatever there is in the others. If its bank is gone, the own account pays. This is the default, with the own account.
- **Automatic** (2027-01-01): the account with the most coins, and then the next, as far as needed. Frozen accounts are passed over. It applies to every payment: orders, the market, trades and upkeep.

**Being paid.** Coins go into the paying account (with automatic payment there is none), then the own account, then the banks, the oldest first, as far as there is room and nothing is frozen. If some still do not fit:

| Coins from | What happens to the rest |
|---|---|
| A market sale or an accepted trade | The whole sale or trade is refused (`ACCOUNTS_FULL`, `PARTNER_ACCOUNTS_FULL`) |
| Income, such as a museum's | Lost |
| A refund, a returned offer, or an admin | Paid anyway, above the limit |
| A raid | Stays in the raided bank |

With automatic payment, sales thus go where nobody can raid them first. The coins of an offer that several accounts paid for come back into the one that gave the most, as far as it has room.

**Moving coins** between own accounts is instant, from anywhere to anywhere.

**Frozen.** While a bank is damaged, or an army with the order to attack it is next to it, nothing goes in or out. Otherwise the coins would be gone at the first shot. That also holds for coins that are chosen to pay.

**The server tariff** takes a percentage of everything a player has in accounts, once per real day at midnight UTC. An admin sets it (22.5), and it is 0 by default. It exists to take money out of the world: the aim is mild inflation, and sales and museums only ever add coins.

- It is taken from the fullest account first, and then from the next. Frozen accounts pay too. It is rounded down, and cannot take more than there is.
- It is an event on the real clock (5.6) that plants the next one. Days that were missed while the server was down are each charged once, with the percentage that was set at that time.
- Coins in an open offer are not counted (30.1).

**In the code:** rules in `economy/banking.ts`; server in `apps/server/src/bank/` (`deposit` and `payOut` in `accounts.ts` are the only ways in and out); table `bank_accounts` (18.13). An account names its holder and its bank separately, so that other players' deposits can come later without a change of structure.

## 9.9 The server account (2027-01-02, owner's request)

What the server takes is kept rather than destroyed: the tariff (9.8) and the market tax (10.6) go to one ledger account per world, the system account `treasury`. Nothing can be paid out of it yet. Admins see what it holds, and what came from each source, on the economy page (22.6). For inflation the coins are as good as gone, since nobody can spend them; the page therefore counts them neither as coins in the world nor as destroyed. Tariffs taken before this were destroyed and are not in it.

# 10. Trading and economic interaction

## 10.1 MVP trading functionality

Implement direct player-to-player trade offers.

An offer should contain:

```text
seller
requested assets
offered assets
expiry_time
status
```

Players can request or offer any eligible tradeable asset.

Barter is fully supported.

Gold can be used as consideration, but is not mandatory.

## 10.2 Trade execution

Use escrow to avoid double-spending.

When a trade offer is created:

1. Validate the seller's offered assets.
2. Transfer the offered assets into escrow.
3. Create the trade offer.
4. Publish a notification.

When accepted:

1. Lock the relevant accounts and offer.
2. Validate the buyer's requested assets.
3. Transfer requested assets into escrow.
4. Transfer both sides' assets to their respective recipients.
5. Record the transaction ledger entries.
6. Mark the trade completed.

All steps must occur in one database transaction.

If any operation fails, the entire transaction rolls back.

When an offer expires or is cancelled, the escrowed assets are returned.

**Implementation (Milestone 8).** `apps/server/src/trade/`; the rules are in `packages/game-engine/src/trade/rules.ts`. The decisions are D6 to D9 of the [Milestone 8 plan](milestone-8-plan.md).

- **An offer goes to one named player**, who can accept or decline it, or to everyone (since the logistics overhaul). An open listing is visible to every player, and the first to accept has it. The seller can cancel it. It lasts 24 real hours unless the seller chooses otherwise, at most 168 (5.6: speed and pause do not move it), and a seller can have 20 open at once (`GAME_CONFIG.trade`).
- **What can be offered:** goods and trophies from one store, the main inventory or a warehouse, units from own finished buildings, and buildings. **What can be asked for:** goods, units by type, and buildings. Trophies cannot be asked for, because nobody can see who holds which. Offering without asking is allowed: it is a gift.
- **Each offer has its own escrow account**, an ordinary asset account. Offered goods, units, buildings and trophies move into it when the offer is made (`TRADE_OFFER`), so nothing can be promised twice. There is no escrow table.
- **A building in escrow keeps working for the seller** until the offer is accepted. What it holds at that moment goes with it; the offer promises nothing about its contents.
- **Coins** (9.8) come out of the paying account (or several, 9.8) into escrow when the offer is made. The offer remembers the account: that is where they return to, and where the seller is paid. They are in the other player's account the moment the offer is accepted, without a convoy.
- **Accepting is one database transaction** in a turn of the world, with one ledger transaction (`TRADE_ACCEPT`) that moves both sides. The buyer chooses which of their buildings the units come from. The buyer's side never enters escrow, since it does not wait for anything.
- **States:** `open`, then `accepted`, `declined`, `cancelled`, `expired` or `void`. All but `accepted` return the escrow to where it came from (`TRADE_RETURN`). Expiry is a real-time `TRADE_EXPIRY` event; an offer past its time cannot be accepted even if the worker is late.
- **Offers are never deleted.** The closed ones are each player's trade history.
- **An offer becomes void** when a building it offers or asks for, took units from, or delivers to is destroyed. The escrow is returned first, so units that came from a destroyed building are lost with it.

## 10.3 Trading restrictions

For the MVP:

- Each participating player must own an operational trading post.
- No order book: a listing is accepted as a whole or not at all.
- No anonymous market trading.
- No automated pricing between players. The market (10.6) is separate.
- No currency creation through trading.
- No credit or loans.

Asset creation and destruction should only occur through valid game mechanics or administrative adjustments.

**Implementation (Milestone 8; trading posts since the logistics overhaul).** An operational trading post is one that is finished and undamaged. The seller needs one to make an offer, and both sides need one when it is accepted. Damaging a rival's trading post is therefore a way to interrupt their trade. Declining and cancelling need none. Until 2026-12-31 this was the bank.

## 10.4 Building transfers

Buildings can be traded as unique assets.

A building transfer changes its owner while retaining its location and physical state.

Its local inventory remains associated with the building and transfers with it.

A transfer of a capital also transfers its protection and its access to the main inventory.

**Implementation (Milestone 8).** `apps/server/src/buildings/ownership.ts`.

- A building can be handed over when it is finished, not being repaired, not under attack or bombardment, and no units from it are waiting in an offer.
- **The past stays with the old owner.** Before the handover, finished jobs are delivered, produced resources are written down and due income is paid.
- **The rest goes with the building:** its contents, its people (7.5), its health and any job in progress, which carries on for the new owner. A continuous recipe is stopped and the defensive setting switched off, because both are decisions of the owner.
- **A bank must be empty** before it can be offered (`BANK_NOT_EMPTY`). The new owner gets an account of their own in it.
- Builders and research are recalculated for both players.
- A sold capital does not earn the seller another free one (7.2).

## 10.5 Delivery (Milestone 8; goods since the logistics overhaul)

**Goods and trophies travel by convoy** (8.10), one in each direction if both sides give some.

- Each side chooses the store its goods leave from and the store it wants to receive in. The main inventory is wherever the player has a capital, so the closest pair is used.
- **They belong to the receiver from the moment of acceptance**, who therefore bears the risk of the road. The other party of the trade cannot raid them; anyone else can.
- A giver without a capital sends from their trading post. A receiver without any store gets the goods at once.
- The receiving store must have room when the offer is accepted (`PARTNER_WAREHOUSE_FULL`, `PARTNER_INVENTORY_FULL`). For what the seller asks, this is also checked when the offer is made. A keep cannot receive a trade (8.13).
- Goods of an offer that is cancelled, declined or expires go back to the store they came from, or to the main inventory if it is gone.

**Units march.** They leave each source building as an army of the new owner and march to the garrison chosen for them (the buyer chooses theirs on accepting; the seller names one in the offer). Teleporting troops would have made trade the fastest way to reinforce a front.

- The column counts against the army limit; a trade that would exceed it is refused. It carries no supplies.
- **Safe conduct.** The other party of the trade leaves the column alone: their armies do not engage it, their guards and guns do not target it, their bombardment waits, and neither side joins a battle against the other. Without this, the columns of a two-way exchange of units would meet on the road and fight. **Third parties can attack it.**
- Safe conduct ends with the new owner's next order to the army.

## 10.6 The commodities market (2026-12-31; prices reworked 2027-01-01)

A bank gives access to a market for raw materials. It buys anything at any time, and sells what it has in stock: what players sold to it, and what merchants bring.

**Commodities** are the resources with a `market` entry in their definition: all of them but Rations. Manufactured goods, including animal products, have none.

```text
price          = base * drift * pressure factor
pressure factor = floor + (1 - floor) * depth / (depth + p)   for p >= 0
                  1 + (1 - floor) * -p / depth                for p < 0
```

**The pressure `p` is the players.** It is what they sold more than they bought.

- Every order moves it at once and without any limit: an order always comes before the model. With `p` = `depth`, the price is a little over half. Selling never takes it below `floor`, 10%; buying can raise it without end.
- **An order pays the area under this curve,** as if it were made one piece at a time. Selling 1,000 at once brings the same as ten sales of 100, except for rounding.
- **It is forgotten,** half of it every 12 hours (`pressureHalfLifeHours`), so a commodity that was dumped recovers without anybody having to buy it back.
- **`depth` is the lever for how hard orders hit** (raised 2027-01-01). Set it against what players produce: with 5,000 for iron, of which two players made over a million a day, every sale was a crash. The half-life only decides how long a hit lasts. A higher floor would also soften crashes, but the market buys without limit there, so it would create many more coins.
- Pressure is kept apart from the stock. What merchants bring does not change a price, and a large stock does not hold it down for ever.

**The drift is the rest of the world.** Every five minutes (`stepMinutes`) it moves by the sum of:

- **noise**, normally distributed, of a size that follows from the `volatility` of the commodity;
- **a trend**, a small push that changes slowly (half-life 12 hours). It gives charts the stretches of rising and falling that plain noise lacks, and something to speculate on;
- **a pull** back to the normal price, which covers half of the way in `reversionDays`. This is the usual model for commodities (mean reversion in the logarithm), as opposed to shares, which may wander off for good.

`volatility` is how far noise and trend together typically move a price in a day. The normal price is the base price, times the **season** for crops, fish and honey: a yearly wave, highest in `peakMonth`.

**The limit.** Drift and recovery together never move a price by more than 0.8% in a step (`maxStepPercent`), up or down. The drift goes first and the recovery gets the room that is left; the other way round, the drift would lean to one side during a long recovery.

**The spread** is what the market asks above what it pays, per commodity. It must be larger than the limit, which the definitions and the admin route check. So buying just before a step and selling right after it loses money: **nobody earns anything by trading back and forth within five minutes, unless somebody else trades as well.** Holding for hours or days can pay, which is wanted (owner's decision). Rounding favours the market too. Searches with a throwaway script found no way for a player to gain from the movement of their own orders alone.

**Merchants** from elsewhere fill the stock of each commodity up to half its `depth`, 3% of that an hour, in one ledger transaction an hour (`MARKET_DELIVERY`, from the system account `merchants`). They never take goods away. Without them the market was mostly empty, and there was nothing to speculate with. Goods are therefore no longer zero-sum (owner's decision), but those of the merchants cost coins, which are destroyed.

| Commodity | Base | Depth | Spread | Volatility per day | Reversion, days | Season: peak, size |
|---|---|---|---|---|---|---|
| Iron | 10 | 50,000 | 2% | 3.5% | 10 | |
| Copper | 12 | 50,000 | 1.5% | 2.5% | 10 | |
| Gold | 100 | 5,000 | 1% | 1.5% | 20 | |
| Wood | 6 | 50,000 | 2% | 3.5% | 10 | |
| Crude oil | 15 | 40,000 | 2% | 5% | 10 | |
| Potatoes | 4 | 24,000 | 1.5% | 0.8% | 5 | June, 5% |
| Fish | 5 | 24,000 | 1.5% | 1.2% | 5 | February, 5% |
| Wheat | 3 | 24,000 | 1.5% | 2% | 7 | May, 6% |
| Corn | 3 | 24,000 | 1.5% | 2% | 7 | June, 6% |
| Sunflowers | 30 | 3,000 | 2% | 2.5% | 7 | August, 8% |
| Honey | 14 | 9,000 | 1.5% | 1% | 7 | March, 5% |

Volatility is about twice that of the real world, so that something happens within a few days of play. Crude oil stays between 0.8 and 1.3 times its base price nine tenths of the time, and potatoes within 6%. Buying oil at a random moment and selling it again pays off in under 1% of cases after an hour, and in about 35% after a day.

**Prices follow real time** (5.6), and go on while the game is paused or the server is down: the worker catches up on every step it missed. A new market, or a commodity that is new to it, starts with 30 days of made-up past, so that there is a chart to look at and a stock to buy.

**No real-world prices.** The transition plan had a trial of an outside API. The owner decided against it (2027-01-01): it can be read ahead of the game, and depends on somebody else.

**Coins** are the money (9.8). The game had none, and using gold would have made one commodity the price of all others. The market creates coins when it buys and destroys them when it sells (system account `mint`). Players can trade them with each other, and lose them to raids on their banks. Since prices recover, steady sellers earn more than they did when sales pressed a price down for good; the tariff (9.8) is there to take out what is too much.

- **An order is carried out at once,** from or into any store of the player at any distance. The market has no place on the map, so there is no road for a convoy to take.
- Coins are paid out of the paying account (or several), and into the player's accounts (9.8).
- The client sends the total it showed as a `limit`. If the price has become worse in between, by an order or a step, the order is refused (`PRICE_CHANGED`).
- **Market tax** (2027-01-02, owner's request). Every market order pays a percentage of its coins to the server account (9.9): a buyer on top of the price, a seller out of it. It is 0.5% by default, an admin sets it (22.5), and it is rounded up, so every order pays at least one coin. It applies to orders by hand, bought materials (8.8) and fills of trade orders (10.7), not to trades between players. The price and its pressure are worked out without it. `marketTax` and `quoteOrder` are in `economy/market.ts`.
- Every world has one market, shared by all players. Its stock is the balance of an asset account, so the ledger guarantees that it cannot sell what it does not have.
- An admin can set a price, a target, a spread and the stock, and stop the random movement (22.5, 22.6).

Rules: `economy/market.ts`; server: `apps/server/src/market/`.

## 10.7 Trade orders of trading posts (2027-01-02, owner's request)

A trading post can be given standing orders to buy or sell goods (resources and items, not coins): up to 8, each for a quantity and a total price in coins, posted once or every so many real hours.

**An order is an offer.** Posting it makes an ordinary open offer (10.2) that every player can accept, which lasts 7 days (`trade.orderHours`). The coins of a buy order, or the goods of a sell order, are in escrow from then on, so an accepted order cannot fail to pay. Order offers do not count towards the 20 a player can have open. While the offer of an order is up, the next posting leaves it alone.

**Goods move like production.**

- What is bought arrives at the post by convoy (10.5), lies there as if the post had made it, and is collected like any production (8.3), so it goes to the store the post delivers to (8.14). The post holds 5,000 at most.
- What is sold is taken from the store that the post draws from (8.14), or from the supplying stores (8.8), all of it from one, and comes back there if nobody wants it. An order without enough goods, or without enough coins, waits: the reason is shown, and it tries again at its next time. One that is posted only once is refused if it cannot be posted.

**The market fills what meets its price.** For a commodity, whenever prices have stepped, an offer whose price is as good as the market's is filled by the market: a buyer gets the change back, a seller gets what the market pays, both less or plus the tax. Players therefore have until the next step, at most five minutes, to accept an order that the market would fill. It needs what a market order needs: a working bank. A filled offer is closed as accepted.

**An order ends** when it is removed, when a once-only order has been accepted, or when the post is destroyed, sold or taken down. Its offer is returned.

**Data-driven.** Any building definition with `tradeOrders: { max, capacity }` (and `trading`) takes orders; nothing else refers to the trading post.

Rules: `trade/orders.ts` in the engine; server: `apps/server/src/trade/orders.ts`; `TRADE_ORDER` is a timer (19.2) in real time.

# 11. Research and manufacturing

## 11.1 Research

Research is a player-level progression mechanic enabled by universities.

Each research definition contains:

```text
research_id
name
description
research_cost
resource_cost
duration
prerequisites
effects
```

Research progresses based on elapsed game time.

Universities generate research points.

The player selects a research project, and points are allocated towards completion.

Initial research examples:

| Research | Effect |
|---|---|
| Improved Mining | Increased mineral production |
| Advanced Manufacturing | Unlocks additional factory recipes |
| Military Logistics | Improved army movement efficiency |
| Defensive Engineering | Increased capital defence bonus |

For the MVP, research effects should be limited to simple numerical modifiers and unlocks.

Avoid a complicated research tree.

**Implementation (Milestone 4).** Definitions are in `apps/shared/src/definitions/research.ts`; the rules are in `packages/game-engine/src/research/`.

| Research | Points | Cost | Requires | Effect |
|---|---|---|---|---|
| Improved Mining | 40 | 50 wood, 50 iron | – | +25% iron, copper and gold |
| Deep Mining | 100 | 100 iron, 50 copper | Improved Mining | +25% iron, copper and gold |
| Advanced Manufacturing | 60 | 50 copper, 25 gold | – | Leads to tanks and artillery |
| Cavalry Training | 40 | 50 wood, 20 gold | – | Unlocks cavalry |
| Military Logistics (Milestone 5) | 60 | 100 wood, 50 iron | – | +20% army speed |

- **Points only.** A project has no duration of its own: it is finished when the player's universities have produced its points. Two universities halve the time. The cost is paid once, at the start. It can be any mixture of resources and items, coins included (7.2).
- **One project at a time per player**, and all universities work on it. The database enforces this. **Two more can wait behind it** (2027-01-02, owner's request; `research.queueLength`). They are paid for when ordered and start by themselves, in order, when the one before is finished; their times follow from it, so nothing is scheduled for them. A project can be queued behind the one it requires. Projects cannot be cancelled, reordered or switched. Pointing universities at different projects is planned for later ([register](../backlog.md), G1).
- **Progress is calculated, not stored.** Points earned = for each university, its rate × the time since it became active or the project started, whichever is later. The same maths, in whole numbers, gives the completion time in advance, and a `RESEARCH_COMPLETE` event is scheduled for it.
- **New universities bring completion forward.** Construction time is fixed, so a university is part of the prediction from the moment it is placed, and the event is rescheduled then.
- **Points are not saved up** while no project is running. Universities contribute only to a project in progress.
- **Damaged universities (Milestone 7)** contribute nothing. Progress adds up several universities, so it is saved whenever one of them stops or starts again: `banked_progress` holds the points up to `counted_from`, and the calculation continues from there with the universities that work. Points already earned are never lost, not even when the university is destroyed. Without a working university a project waits.
- **Unlocks live on the thing unlocked:** a recipe names its `requiresResearch`. The research definition does not repeat it.

**Research added in Milestone 8.** The tree has six branches. One project at a time still applies, so choosing a branch is a real decision, and neighbours end up with different armies.

| Branch | Chain (what each step gives) |
|---|---|
| Industry | Petrochemicals (refinery fuel) → Explosives |
| Infantry | Firearms (machine gunners) → Anti-Tank Weapons → Field Fortification (dug in after 30 minutes) |
| Mobile | Cavalry Training → Motorisation (engines, armoured car) → Armoured Warfare (tank; also needs Advanced Manufacturing) |
| Artillery | Advanced Manufacturing and Explosives → Ballistics (field artillery, shells) → Siege Artillery (howitzer) or Rangefinding (+1 range) |
| Engineering | Explosives → Military Engineering (engineers, watchtower) → Defensive Engineering (bunker, +10% capital defence) |
| Logistics | Military Logistics → Field Supply (armies carry twice as much), and Military Logistics II to IV (speed) |

A research definition can now change fighting as well as production: `digInMinutes`, `rangeBonus`, `supplyCapacityPercent` and `defenceBonusPercent`.

**Research for convoys (2027-01-02).** A definition can raise the number of convoys with `convoyLimit`; several add up.

| Research | Requires | Gives |
|---|---|---|
| Dispatch Offices | Military Logistics | 5 more convoys |
| Freight Network | Dispatch Offices, Railways | 10 more convoys |

**Research added with the wonders (2026-12-31).** Each opens a building of 7.2.

| Research | Points | Requires | Gives |
|---|---|---|---|
| Electrification | 80 | Petrochemicals | Power station |
| Railways | 80 | Military Logistics | Railway station; convoys 10% faster (`convoySpeedPercent`) |
| Customs Law | 40 | – | Customs house |
| Field Medicine | 50 | – | Field hospital |
| Antibiotics | 120 | Field Medicine | Hospitals save 15% more (`recoveryPercent`) |
| Salvage | 40 | – | Scrapyard |
| Radio | 80 | Electrification | Radio tower |
| Cinema | 60 | – | Film studio |
| Horology | 200 | Advanced Manufacturing, Electrification | Clock tower |

## 11.2 Manufacturing

Factories execute recipes.

Each recipe has:

- Input asset definitions and quantities.
- Output asset definitions and quantities.
- Duration.
- Optional research requirements.

Manufacturing jobs persist independently of player sessions.

On completion, the output is credited to the factory's asset account.

The inputs are consumed atomically when production begins.

Military equipment produced in factories must be transferred to a barracks or outpost before deployment.

**Implementation (Milestone 4).** Definitions are in `apps/shared/src/definitions/recipes.ts`. Manufacturing and recruitment are the same mechanism: a building turns inputs into outputs over time.

| Recipe | Made at | Inputs | Output | Time | Requires |
|---|---|---|---|---|---|
| Fuel | Factory | 20 crude oil | 10 fuel | 30 min | – |
| Fuel | Oil Refinery | 20 crude oil | 15 fuel | 20 min | – |
| Tank | Factory | 50 iron, 10 copper, 20 gold, 10 fuel, 2 engines | 1 tank | 4 h | Armoured Warfare |
| Infantry | Barracks | 15 iron, 10 wood | 1 infantry | 10 min | – |
| Cavalry | Barracks | 20 iron, 15 wood, 5 gold | 1 cavalry | 20 min | Cavalry Training |
| Ammunition | Factory | 5 iron, 2 copper | 5 ammunition | 5 min | – |
| Firearms | Factory | 10 iron, 5 wood | 1 firearms | 10 min | Firearms |
| Engines | Factory | 30 iron, 10 copper | 1 engines | 30 min | Motorisation |
| Explosives | Oil Refinery | 10 crude oil, 5 copper | 5 explosives | 20 min | Explosives |
| Shells | Factory | 10 iron, 1 explosives | 5 shells | 10 min | Ballistics |
| Machine gunners | Barracks | 15 iron, 10 wood, 2 firearms | 1 | 20 min | Firearms |
| Anti-tank gunners | Barracks | 15 iron, 10 wood, 2 firearms | 1 | 20 min | Anti-Tank Weapons |
| Engineers | Barracks | 15 iron, 20 wood, 5 explosives | 1 | 30 min | Military Engineering |
| Armoured car | Factory | 40 iron, 20 copper, 10 fuel, 1 engines | 1 | 2 h | Motorisation |
| Field artillery | Factory | 60 iron, 25 wood, 15 copper | 1 | 3 h | Ballistics |
| Siege howitzer | Factory | 130 iron, 30 wood, 40 copper | 1 | 6 h | Siege Artillery |

The recipes of chicken and cow farms are in 8.7.

**Equipment is used up when a unit is made** (firearms, engines). It is not a per-unit loadout, which would need a separate asset for every combination. It makes a chain between buildings, and something to trade.

- **Batches, not queues.** In most buildings a job makes a quantity of 1 to 100 (`maxJobQuantity`). Inputs and time scale with it, everything is paid at the start, and the whole batch is delivered at the end. A building runs one job at a time, which the database enforces. Jobs cannot be cancelled.
- **Continuous buildings** (`recipeMode: 'continuous'`; owner's decision, 2026-12-31) are given a recipe instead of a batch. They make it one unit at a time, until they are stopped or given another one. The refinery and the animal farms work like this. All units of a building share one row in `production_jobs`, one after the other, so the table does not grow with them.
  - Each unit is an ordinary job with a quantity of 1: paid for when it starts, delivered when it is finished. The next begins at the exact moment the last one ended, also when the worker is late.
  - If an input runs out the building waits, and the owner is told once. It goes on by itself as soon as the central inventory holds enough again.
  - Stopping or changing the recipe lets the unit in progress finish. Damage pauses it like any job.
- **Factories can do both** (`recipeMode: 'either'`; owner's decision, 2026-12-31). The owner switches continuous production on by choosing a recipe for it. A batch in progress is finished first, and no new batch can be started until it is switched off.
- **Inputs come from warehouses that supply the building, then the player's central inventory** (8.8), at any distance. Outputs go to the building's own inventory.
- **A job keeps the outputs it was started with**, so editing a recipe does not change jobs already running.
- **Late workers do not matter.** A due job counts as finished as soon as anyone looks at it. Commands first make everything that is due permanent (`settleBuildings`), and the worker's `MANUFACTURING_COMPLETE` event does the same if no command got there first.
- **Damage pauses a job (Milestone 7).** After the repair it continues with the time that was left. If the building is destroyed the job is `lost`, and so are its inputs.

# 12. Military system

This is the other major pillar of the MVP.

The military system should be based on armies as independent entities with persistent compositions and movement parameters.

## 12.1 Unit definitions

Each unit type has a data-driven definition.

Suggested fields:

```text
unit_type_id
name
asset_definition_id
health
attack
defence
mobility
siege_power
recruitment_cost
recruitment_time
```

Initial unit types:

| Unit | Characteristics |
|---|---|
| Infantry | General-purpose, moderate speed |
| Cavalry | Fast, relatively mobile |
| Tank | Heavy, slow, high attack and siege capability |

These statistics are examples and should be configurable.

Unit definitions are shared between the asset and combat systems.

**Implementation (Milestone 4, rebalanced in Milestone 8).** `apps/shared/src/definitions/units.ts`. Mobility decides army speed (12.5); the rest decides battles (14.3). A unit's id is also its asset id, and its cost and time are on its recipe (11.2). Soldiers are trained at a barracks; vehicles and guns are built at a factory and moved to a garrison.

| Unit | Kind, line | Attack soft / armoured | Health | Defence | Mobility | Siege | Special | Role |
|---|---|---|---|---|---|---|---|---|
| Infantry | soft, front | 4 / 1 | 10 | 5 | 1.0 | 1 | | Cheap screen |
| Cavalry | soft, front | 8 / 1 | 12 | 3 | 1.8 | 0.5 | Flanker | Raid guns, pursue |
| Machine gunners | soft, front | 14 / 0 | 10 | 5 | 0.8 | 0 | Dug-in bonus | Stop infantry |
| Anti-tank gunners | soft, front | 2 / 20 | 10 | 5 | 0.8 | 2 | Aim at armour; dug-in bonus | Stop tanks |
| Engineers | soft, front | 2 / 2 | 10 | 4 | 1.0 | 6 | | Cheap siege |
| Armoured car | armoured, front | 14 / 4 | 30 | 10 | 2.0 | 2 | Flanker | Fast raider |
| Tank | armoured, front | 24 / 30 | 60 | 25 | 0.7 | 8 | | Breakthrough |
| Field artillery | soft, rear | 30 / 8 | 15 | 1 | 0.6 | 10 | Range 4 | Ranged support |
| Siege howitzer | soft, rear | 6 / 4 | 20 | 1 | 0.4 | 30 | Range 5 | Destroys buildings |
| Inflatable tank | armoured, front | 0 / 0 | 6 | 0 | 1.5 | 0 | Looks like a tank; draws fire (12.7) | Bluff |

Before the rebalance cavalry was simply a worse infantry and composition did not matter. The tank's siege power fell from 12 to 8, so that engineers and artillery are the siege specialists.

## 12.2 Recruitment and storage

Units are recruited through barracks or manufactured through factories.

Units are stored in the military building's asset account.

A player may own as many military storage buildings as permitted by the physical world and available resources.

There is no separate global troop inventory.

**Implementation (Milestone 4).** Units are fungible assets (12.1) held in building inventories.

- Recruitment is a production job at a barracks (11.2), so soldiers appear in its garrison directly.
- A **garrison** is any building whose definition says so (7.2): barracks and outposts, and since Milestone 7 also capitals and universities, so that important places can have guards. It has no capacity limit yet.
- **Units in a garrison defend it** (16.3). Units waiting in a factory do not: they have no crew yet, and can be captured (16.7).
- **Transfer:** units finished at a factory can be moved to an own garrison within 6 tiles (`unitTransferRange`). It is instant and free. The short range stops tanks from appearing at the far end of the world.
- **Units leave a garrison as an army** (12.3).
- The logistics of goods and units will be reviewed as a whole after the MVP ([register](../backlog.md), G2).

## 12.3 Army formation

Players select a military building and open its garrison interface.

They choose unit types and quantities to deploy.

The server:

1. Validates available quantities.
2. Creates a new unique army.
3. Creates an army asset account.
4. Transfers the selected units from the building account to the army account.
5. Sets the army's initial position to the building's location.
6. Records the deployment operation.

Army composition can be changed through valid transfer operations when the army is in an appropriate state.

**Implementation (Milestone 5).** `apps/server/src/armies/units.ts`.

- **Deploy, split, reinforce, merge and station are one operation:** units go from one holder to another, where a holder is a garrison or an army and at least one side is an army. There is one set of rules, and one place that writes the ledger.
- **Conditions:** the player owns both sides, buildings are finished garrisons, armies are standing still, and the two are within 1 tile (`army.interactionRange`). Distance to a building is measured from the centre of its tile.
- **An army left without units is disbanded.** Its row is kept, because the ledger refers to it. Splitting off everything is refused, since it would only rename the army.
- **Limit:** 20 armies per player (`army.maxPerPlayer`). Units that come out of a building by themselves (16.3) may exceed it. - **An army sent to an own garrison goes inside when it arrives** (Milestone 7; 12.6). An army standing within 1 tile can still be stationed by hand, also only some of its units.
- **Locks** are always taken in the same order: the player's account (only when creating an army), then buildings, then armies, each by id. Two commands can therefore never block each other for good.
- Composition is private. Other players see the name, owner, position, route and total size, and the server never sends them more than that.

**Size tiers and names (owner's decision, 2026-12-31).** An army belongs to a tier by its number of units. The ladder follows the US Army, with rough sizes:

| Tier | From | Examples of random names |
|---|---|---|
| Team | 1 | Bravo Team, Viper Team |
| Squad | 5 | 3rd Squad, The Thunder Squad |
| Platoon | 16 | 2nd Platoon, The Phoenix Platoon |
| Company | 60 | Charlie Company |
| Battalion | 250 | 75th Battalion |
| Brigade | 1,000 | 173rd Brigade |
| Division | 5,000 | 4th Division |
| Corps | 20,000 | 5th Corps |

- **Data:** tiers, patterns and words are in `apps/shared/src/definitions/army-names.ts`; the rules are in `packages/game-engine/src/military/names.ts`.
- **Every new army gets a random name** that fits its size, also when it is split off or comes out of a building as a guard. No two present armies of a player share a name, not even apart from the tier: with a "3rd Squad" there is no new "3rd Platoon", because the two could become equal later.
- **The name follows the size when units are moved.** After a merge, reinforcement, split or partial stationing, the last tier word in the name is replaced: "The Phoenix Squad" becomes "The Phoenix Platoon". This also holds for names chosen by players. A name without a tier word stays as it is.
- **Losses do not rename an army.** What is left of a battalion is still that battalion, and reports of the battle stay clear. The icon does follow the present size (17.3).
- **Renaming:** the owner can change the name at any time, up to 32 characters, and everybody sees it. An empty name asks for a new random one. Players may choose a name that is in use, since everything refers to the id.
- In messages to others the owner comes first and a leading "The" is dropped: "Bob's Phoenix Platoon".

## 12.4 Army movement

Armies use continuous map coordinates.

An army stores:

```text
army_id
owner_id
current_start_x
current_start_y
destination_x
destination_y
departure_game_time
arrival_game_time
movement_status
```

The server calculates the arrival time when movement is issued.

The client calculates the current position using interpolation:

```text
progress =
    (game_now - departure_time)
    / (arrival_time - departure_time)

x = start_x + (destination_x - start_x) * progress
y = start_y + (destination_y - start_y) * progress
```

The resulting progress is clamped between zero and one.

The server only needs to update an army when a significant event occurs, such as arrival, interception, retreat or battle formation.

**Implementation (Milestone 5).** Rules in `packages/game-engine/src/military/movement.ts`, orders in `apps/server/src/armies/service.ts`.

- **Positions are in tiles, with decimals.** The centre of tile (3, 4) is (3.5, 4.5).
- **Only the current leg is stored:** start, destination, departure and arrival. A standing army has a leg from its position to itself, so there is no movement status that could disagree with the clock. "Moving" means that the arrival time has not passed.
- **Server and browser use the same function** for the position, so nothing is sent or saved while an army travels.
- **An army has arrived when the clock says so**, even if the worker is late. The `ARMY_ARRIVAL` event only notifies the owner. An event left over from a replaced order no longer matches the arrival time, and does nothing.
- **Water and mountains stop armies** (2027-01-02), which go round them (12.8). Terrain does not change their speed.

## 12.5 Army movement speed

Movement speed is influenced by:

- Total unit count.
- Unit composition.
- Mobility statistics of each unit type.

Use a configurable formula.

Suggested starting model:

```text
composition_mobility =
    weighted average unit mobility

size_modifier =
    1 / (1 + size_coefficient * ln(1 + total_units))

army_speed =
    base_speed
    * composition_mobility
    * size_modifier
```

This provides two desired properties:

- Larger armies travel more slowly.
- Armies containing heavy units travel more slowly.

It also creates an incentive to deploy several smaller groups and assemble them at a destination.

All speed parameters should be exposed through game definitions.

**Implementation (Milestone 5).** The model above, with a base speed of 8 tiles per game hour and a size coefficient of 0.05 (`army` in the game configuration), multiplied by research bonuses (11.1).

| Army | Tiles per game hour |
|---|---|
| 1 infantry | 7.7 |
| 20 infantry | 6.9 |
| 100 infantry | 6.5 |
| 20 cavalry | 12.5 |
| 20 tanks | 4.9 |

- **Speed is fixed when the order is given.** Research finished during a journey counts from the next order.
- Mobility is an average, so cavalry speeds tanks up. The alternative, the pace of the slowest unit, is in the [register](../backlog.md) (G20).

**Fuel (Milestone 8).** An army with vehicles and no fuel moves them at half speed (14.9). It loads what it can before it sets out.

## 12.6 Army commands

The MVP should support:

- Move to position.
- Cancel movement.
- Redirect movement.
- Inspect composition.
- Join an existing battle.
- Retreat from battle.
- Pursue another army.

A movement order is always server-authoritative.

**Implementation (Milestone 5).** Move, redirect, stop and inspect. Joining, retreating and pursuing came with battles (Milestone 6; see 13.4, 15.1 and 15.2).

- **Redirecting** starts a new leg from where the army is at that moment. No distance is lost or gained.
- **Stopping** makes the army stand where it is. It does not turn back.
- Destinations must be inside the world, and can be any point, not only the centre of a tile.

**Implementation (Milestone 7).** Two orders aim at a building instead of a point. `apps/server/src/armies/orders.ts`, `actAtBuilding` in the engine.

| Order | Given by choosing | On arrival |
|---|---|---|
| Station | An own, finished garrison as the destination | The army goes inside and is disbanded; its units join the garrison |
| Attack | Another player's building as the destination | The army stops 1 tile away and attacks (16.2) |

- **The order stays with the army** (`target_building_id`, `target_order`) until it is carried out, replaced, or impossible. An army drawn into a battle on the way resumes it afterwards if it wins.
- It is carried out by the military simulation, so it happens at the right game time however late the worker is.
- If the building is gone when the army gets there, it stands where it is.
- In a battle, choosing a rival's building is an ordinary retreat to that place.

**Escort (2027-01-02).** Choosing an own convoy attaches the army to it until the convoy arrives or the army gets another order (8.10).

## 12.7 Sight and decoys (2026-12-31)

Everybody sees where armies and convoys are, and how large. What they consist of is private, unless a building with `reveals` is close: the Radio Tower tells its owner about foreign armies, garrisons and cargo within 12 tiles.

- **Only while it lasts.** Nothing is remembered: what leaves the radius is unknown again.
- **A question of its own** (`GET /api/intelligence`, 20.12). Public views stay the same for everybody, which keeps world events simple, and the client asks again every 10 seconds while the player has a tower.

**Decoys.** A unit with `appearsAs` is shown as another unit to everybody who only looks from outside. An Inflatable Tank counts as a tank to a radio tower.

- **It is found out when the shooting starts:** those who take part in a battle see the real units.
- **It draws fire.** `drawsFire` multiplies a unit's share of the enemy's fire. That of an Inflatable Tank counts eightfold, so a few of them protect the real tanks beside them for a round or two.
- It has no attack, carries no plunder, and is worth nothing to a scrapyard.

Rules: `military/sight.ts`; fire in `military/combat.ts`.

## 12.8 Ways over land (2027-01-02)

Convoys and armies cannot cross water or mountains (owner's request). It is built so that boats and mountain troops can use it later.

### Rules

- **Terrain says what it stops.** `blocks` in a terrain definition lists movement classes. `convoy.movement` (`wheeled`) and `army.movement` (`foot`) say which one each is. Both water and mountains block both. A bridge, a ship or a mountain unit needs a new class or a new entry, not new code.
- **The two ends can always be stood on.** A warehouse on a mountain, or a building on the water, is left and entered across an edge. Buildings in between block nothing.
- **Nothing slips through a corner.** Two blocked tiles that touch diagonally are a wall.
- **Where there is no way,** whatever moves goes to the reachable tile closest to its goal as the crow flies, and stops. Its owner is told.
- **A stopped convoy goes home.** It waits 6 game hours (`convoy.strandedWaitMinutes`) and looks once more. If there is still no way, it turns back to the store it left from. Where that is gone, or was never its owner's (traded goods, plunder), it takes the closest store it can reach in a straight line among those with a way. A schedule does not send a convoy that could not get there; it says so and tries again next time.
- **Ground that cannot be left.** Whoever is in the middle of blocked ground, with nothing open beside them (a building in a lake, say), makes straight for the closest open tile.
- **Which store goods go to has not changed.** Redirected convoys, plunder and deliveries still choose by straight distance.
- Speed is unchanged, so a detour takes longer. An escort walks the convoy's way.

### Armies (2027-01-02)

Every march goes over land: moving, retreating, entering, attacking, joining, escorting and pursuing.

| Order | Where there is no way |
|---|---|
| March | It stops at the closest land it can reach. A march into water or a mountain ends on the shore. If it is there already, the order is refused (`NO_WAY`) |
| Enter or attack a building | It walks as close as it can, then gives up the order and its owner is told |
| Bombard | It walks as close as it can. Out of range, the bombardment ends |
| Pursue, raid, escort | It waits as close as it can get, and follows again when the other changes course |
| Retreat | Refused if the way would end inside the battle |

- **An attack stops at the first point of the way that is in range** of the building, not on a straight line from it.
- **A march may end on water or a mountain only where something is**: a building, or a battle.
- **Range, sight, battles and guns ignore terrain in between.** Two armies on either side of a river fight if they are within 2 tiles.
- **Preview.** `GET /api/armies/routes` says how far each of the player's armies would march to a place, and whether it would get there. The order banner and the dialog that picks an army use it; until it answers they show the straight distance.

### Journeys with turns

A `MovementLeg` has an optional `via`: the points where it turns. The speed is constant over its whole length, so the position still follows from the leg and the clock, and nothing is saved or sent while something travels. Encounters are still calculated exactly (13.2): every turn is one more moment at which a velocity changes. Saved in the `via` column of `convoys` and `armies` (escorts need it too).

A change of speed, when an escort joins or leaves, keeps the way ahead. A new way is only looked for when somebody gets an order, a convoy sets out, loses its destination or has waited, or a pursuit or raid has to follow a change of course.

### Meeting over land

**Encounters are still predicted, not found by ticking (decided 2027-01-02).** Everything still moves in straight pieces at constant speed, so the moment two come within reach has an exact answer for any number of turns. A pursuer aims as follows (`interceptLeg`): first where it would meet the target as the crow flies; if the way there is longer, it aims where the target will be by the time it arrives, up to 8 times, and then at the end of the target's way. It may so meet the target a little later than the best possible, never not at all. Ticking would only be needed if movement stopped being predictable, for example if units steered around each other (T14).

### Finding the way

| Part | Where |
|---|---|
| Grid, regions, A* and straightening | `world/tile-search.ts`. It imports nothing, so a worker thread can load it |
| Cache, and exact start and end points | `world/router.ts` |
| One router per world and kind of blocked terrain, and the worker | `apps/server/src/routing` |

- **Regions.** When a grid is built, joined tiles get one number. Whether there is a way is then known at once, and a search never floods the map to find out that there is none.
- **A\* over eight neighbours,** with ties broken by tile number, so the same question always has the same answer, also after a restart.
- **Straightening.** Every tile that can be passed by going straight is left out. A way is a few points (4 on average), which is what is stored and sent.
- **Cache.** The 10,000 ways used last, by pair of tiles, and the same way back. Terrain is all they depend on, so they serve all players.
- **Worker thread.** The simulation needs an answer at once, so the router searches on the spot if it has to. What can be foreseen is searched in a worker: asking how long a journey takes (`GET /api/convoys/route` and `GET /api/armies/routes`, which the client does before anyone gives the order) fills the cache, and the send that follows finds it there. If the worker fails, the router searches itself.
- **Not done: a second level of chunks (HPA\*).** On the 128 × 128 map a search takes 0.17 ms in the middle case and 2.6 ms at worst of 500 random pairs; on the same map repeated to 384 × 384, 1.4 ms and 9 ms (measured 2027-01-02). It would add code and give worse ways. Look again for much larger worlds.

# 13. Battle formation and proximity detection

## 13.1 General behaviour

Battles form when hostile armies enter a defined proximity threshold.

This does not require the armies to occupy the same tile.

Use Euclidean distance:

```text
distance =
    sqrt((army_a.x - army_b.x)^2
       + (army_a.y - army_b.y)^2)
```

Example:

```text
Battle engagement radius: 2 world units
```

The threshold is configurable.

## 13.2 Proximity scanning

A background worker checks deployed armies periodically.

Suggested default:

```text
Every 60 game seconds
```

For each army:

1. Calculate its current position.
2. Identify nearby armies.
3. Ignore armies owned by the same player.
4. Check whether either army already belongs to a battle.
5. Create a new battle or update an existing engagement.
6. Assign participating armies to the appropriate side.

The implementation should also consider the movement segments between scans, so armies passing through each other's proximity cannot inadvertently miss an encounter.

For the alpha, a simple pairwise scan is acceptable for a small world. Use coordinate bucketing or a spatial index if army numbers grow.

**Implementation (Milestone 6): encounters are calculated, not scanned.** Everything moves at constant speed in straight pieces (12.8), so the moment two of them come within 2 tiles has an exact answer. `firstContact` in `packages/game-engine/src/military/encounters.ts` solves it. Nothing can slip through between two scans, at any game speed.

Everything military runs in one pure function, `advanceMilitary` (`military/simulation.ts`). It repeats:

1. Find what happens next: an army leaves a battle, an army reaches a battle, two armies meet, or a round is due. That is also the order in which simultaneous things happen.
2. If that is later than the present, stop.
3. Apply it at the exact moment it happens.

`withMilitary` (`apps/server/src/battles/military.ts`) connects it to the database and is the only way to change an army or battle:

- **It locks the world**, brings the simulation up to the present, runs the player's command, and lets the simulation react. A command therefore never acts on a state in which an overdue battle has not started yet.
- **The state decides, not events.** The next military moment is calculated from the state when it is asked for (19.2). A late server gives the same result as a punctual one, which the tests check.
- **One lock per world** costs parallelism that 16 players do not need, and rules out deadlocks and races between armies of several players.

This is a deliberate choice for the MVP and may change. Path finding fits it: a journey has turns, and is checked piece by piece (12.8). A pseudo-real-time simulation would replace the inside of `advanceMilitary` with fixed time steps, while commands, storage and client could stay as they are. See T14 in the [long-term register](../backlog.md).

## 13.3 Battle formation

When a new encounter occurs:

- Create a unique battle.
- Set its location to the encounter position.
- Create two opposing sides.
- Assign the original armies to those sides.
- Halt their movement and store their battle positions.
- Schedule the first combat resolution.
- Notify relevant players.

All armies must belong to at most one active battle at a time.

## 13.4 Multiple players per side

A battle can contain multiple players and multiple armies on either side.

There is no global alliance system in the MVP.

Instead, support battle-specific participation.

Rules:

- Additional armies owned by an existing participant automatically join their owner's existing side.
- A player can explicitly order an army to join either side of an existing battle.
- An army approaching an existing battle without a join order is hostile by default and joins the opposing side of its nearest opposing participant.
- A player can withdraw individual armies from their side without necessarily ending the battle.

This supports temporary cooperation without introducing a full diplomacy system.

**Implementation (Milestone 6).**

- Any two armies of different players fight when they meet. There is no choice and no diplomacy. **Units in a garrison are not involved**, neither as attackers nor as targets.
- The battle is placed halfway between the two armies. Side 1 is the army that had been on its course or spot for longer.
- **An arriving army takes a side** by the first rule that applies: its owner's side; the side it was ordered to join; the side against the army it is pursuing; the side against the nearest army there.
- A player can never be on both sides. An order to join the other side is refused.
- An army in a battle cannot be split, merged or stationed.
- **Winners leave each other alone** for as long as none of them gets an order. An army that gets one has 30 game minutes in which nobody can draw it into a battle, enough to walk away. Without this rule, winning together would start a battle between the winners.

# 14. Battle resolution

## 14.1 Battle structure

A battle contains:

```text
battle_id
location_x
location_y
created_at_game_time
next_resolution_game_time
status
```

Associated records:

```text
battle_sides
battle_participants
battle_rounds
battle_events
```

A battle participant is an army.

The side is the grouping of armies and players fighting together.

**Names and seeds.** Every battle gets a random name when it begins, such as "War of Berries" or "The Lonely Night". Names are built from patterns and word lists in `apps/shared/src/definitions/battle-names.ts`, so adding words needs no code. They are not guaranteed to be unique; the id identifies a battle.

The server also gives each battle a random **seed**, which decides everything about it that is left to chance: its name, its luck (14.3) and its trophy (14.7). Each round draws from the seed and its own number, so a battle comes out the same however late the worker processes it, and can be replayed when debugging. The seed is never sent to clients, because it would reveal the outcome.

## 14.2 Resolution interval

Default:

```text
5 game minutes
```

This is configurable globally or per battle.

Each resolution round:

1. Load all active armies.
2. Aggregate unit compositions by side.
3. Calculate effective attacking power.
4. Calculate defensive modifiers.
5. Calculate incoming damage.
6. Calculate casualties.
7. Apply casualties to the army asset accounts.
8. Record the round.
9. Determine whether either side has been eliminated.
10. Schedule the next round if the battle continues.

Calculations must use actual unit quantities.

Avoid simulating each individual unit separately.

## 14.3 Example combat calculation

Use a simple configurable model.

```text
side_attack =
    sum(unit_count * unit_attack)

side_durability =
    sum(unit_count * unit_health)

defence_modifier =
    function of unit defence,
    terrain and capital bonuses

incoming_damage =
    opposing_attack
    * battle_round_multiplier
    * defence_modifier

casualties =
    incoming_damage
    / weighted_average_unit_health
```

The actual formula should use deterministic rounding and distribute losses across unit types using a consistent allocation algorithm.

For the initial implementation, use deterministic calculations.

If a small random combat modifier is later introduced, it must be seeded and recorded so that battle resolution can be reproduced during debugging.

The purpose of the initial formula is to provide tunable combat behaviour, not realistic military simulation.

**Implementation (Milestone 6, extended in Milestone 8).** `packages/game-engine/src/military/combat.ts`. The proposal behind the extension is [battle depth](../battle-depth-plan.md).

```text
damage from one kind of unit = count * attack against the target's kind * situation * damageRate
                               spread over the enemy's unit types (see below)
damage taken                 = its part * situation of the target * defenceScale / (defenceScale + defence)
units lost                   = whole multiples of the unit's health in the damage taken so far
```

- Both sides strike at the same time, with the numbers they had before the round.
- **Soft and armoured.** Every unit is one or the other and has an attack value against each. This is what lets some units counter others.
- **Who gets hit.** Fire is shared by the health of each enemy type. Anti-tank guns aim at armour only, for as long as there is any in front of them; otherwise a few tanks among many infantry would hardly be shot at.
- **Front and rear.** Artillery stands in the rear and the front screens it:

  ```text
  screen      = min(1, front health / (2 * rear health))
  rear weight = 1 - 0.8 * screen      (what the rear is spared goes to the front)
  ```

- **Flankers** (cavalry, armoured cars) send half of their attack straight at the rear. Against an army without one they fight like anyone else.
- **Damage that does not cost a whole unit is kept as wounds.** Otherwise small armies could never hurt each other. Since Milestone 8 wounds stay with the army after the battle and heal steadily over 6 game hours, so that leaving and returning no longer heals.
- **Situation:** terrain, digging in, cover, capital, stance and supplies multiply what is dealt and taken (14.11, 14.12, 14.9).
- **Pace:** with supplies, 20 against 10 infantry takes about 2 game hours, and two equal armies of 20 about 5 (between 4 and 7). `damageRate` controls this. Without ammunition battles are much slower (14.9).

**Luck between equals.** The closer two sides are, the more is left to chance. A clear advantage always decides the battle.

```text
strength of a side = sqrt(attack * endurance)      endurance = health, allowing for defence
evenness           = weaker strength / stronger strength
luck               = max * (evenness - vanishesAt) / (1 - vanishesAt), at least 0
damage dealt      *= 1 + luck * (3 * r^2 - 1)      r = random from 0 to 1, per side and round
```

- With full luck a side deals between nothing and three times its usual damage in a round. The average stays the same.
- It is measured again every round, so a lucky streak that opens a gap also ends the chaos.
- Evenness compares strength, not numbers: 100 infantry and 10 tanks are close, although one side has ten times the units.
- Measured over 2,000 battles each, with 20 infantry on the first side:

| Against | First side wins |
|---|---|
| 20 | about 50% |
| 19 | 72% |
| 18 | 89% |
| 17 | 98% |
| 16 or fewer | 100% |

The size of the armies hardly matters: 200 against 180 also ends in about 90%.

The numbers are in `GAME_CONFIG.battle`:

| Setting | Value | Meaning |
|---|---|---|
| `engagementRadius` | 2 | Tiles within which armies fight, and the size of a battle |
| `roundMinutes` | 5 | Game time between rounds |
| `damageRate` | 0.1 | Part of the attack dealt as damage per round |
| `defenceScale` | 10 | A unit with this much defence takes half the damage |
| `retreatLossPercent` | 5 | Units left behind when leaving a battle (15.1) |
| `screen.frontHealthPerRear`, `screen.strength` | 2, 0.8 | How well the front shields the rear |
| `flankShare` | 0.5 | Part of a flanker's attack that goes at the rear |
| `minimumDamage` | 0.5 | The least part of damage that the situation can leave |
| `woundHealMinutes` | 360 | Time in which wounds heal |
| `luck.max` | 1 | Luck between two equal sides: 0 is none, 1 the most |
| `luck.vanishesAt` | 0.5 | Evenness at which luck is gone |
| `truceMinutes` | 30 | Time in which an army that got away cannot be drawn into a battle |

## 14.4 Casualty allocation

Casualties are deducted from the participating armies.

A proportional allocation across unit types is a suitable starting point.

When allocating casualties across multiple armies:

- Calculate side-level losses.
- Allocate losses among participating armies proportionally to their contribution.
- Apply a deterministic rounding rule.
- Never produce negative unit quantities.

The server must persist the resulting compositions.

**Implementation (Milestone 6).** Losses are allocated by health over every unit type of every army at once, so there is no second step per army. They leave the game through the ledger, in one transaction per round, to the system account `battle`. An army without units is disbanded.

## 14.5 Battle reinforcement

Players can reinforce a battle at any time.

There are two ways:

**Direct deployment**

An army already positioned near a battle can be ordered to join one of its sides.

**Moving reinforcement**

An army moves towards an active battle. Upon entering its engagement radius, it joins the selected side.

New arrivals become active participants and are included in the next applicable resolution round.

This allows small, fast units to arrive before larger, slower formations.

## 14.6 Battle victory

A side loses when all of its armies are either:

- Destroyed; or
- Outside the engagement radius due to retreat.

When a side is eliminated or successfully withdraws, the opposing side wins.

The server records:

- Winning side.
- Losing side.
- Participating players.
- Participating armies.
- Casualties.
- Beginning and ending times.
- Battle round history.

A participant withdrawing does not immediately end the entire battle if other armies remain on that side.

## 14.7 Trophies

Every victory brings a trophy: a Victory Medal, a Victory Cup or a Captured Standard, chosen by the battle's seed (14.1).

- **Who gets one:** each player on the winning side with an army still there at the end. Allies get one each, of the same kind. Players whose armies retreated or were destroyed get none, and neither does anyone when both sides perish.
- **Only for real battles.** Each side must have had at least 5 units (`battle.trophyMinimumForce`) *at one time*. `largestForces` works this out from the stored rounds: those who fought a round are those left after it plus those lost in it. Adding up everybody who ever arrived would let players feed in soldiers one by one. Victors of a smaller battle are told why they get nothing.
- **What it records:** the battle's id and name, the place, the time, and a sentence such as "Alice defeated Bob in 12 rounds, with 40 units against 12. They lost 2 and 12." This is fixed when it is awarded. If a player is renamed later, the trophy keeps the old name.
- It earns coins in a museum (8.12), and has no other effect on the game. It is an asset like any other (9.1), awarded in a `TROPHY` transaction from the `battle` system account, in the same database transaction that ends the battle.

## 14.8 Matchups

At equal cost, with average luck:

| Fight | Winner |
|---|---|
| Infantry against cavalry | Infantry |
| Cavalry against infantry and field artillery | Cavalry, by riding round the screen |
| Infantry and field artillery against infantry | The side with artillery |
| Machine gunners against infantry | Gunners when dug in, infantry in the open |
| Anti-tank gunners against tanks | Guns when dug in, tanks in the open |

So guns are weak in a meeting fight and strong when placed in advance, and the answer to them is tanks against machine guns, infantry against anti-tank guns, and artillery against either. `packages/game-engine/src/military/duel.test.ts` fixes these, so that later balancing cannot undo them by accident. `pnpm battle:sim "<army>" "<army>"` shows how often luck turns a fight round (with the current numbers the expected side wins about 70% to 85% of the time in close pairings).

## 14.9 Supplies

War has a running cost. Armies carry ammunition, fuel and shells, which are ordinary items in the army's asset account.

| Units | Used per battle round |
|---|---|
| Soldiers and cavalry | 1 ammunition per 10 units |
| Armoured cars and tanks | 1 ammunition and 1 fuel per 10 units |
| Field artillery and howitzers | 1 shell per 5 guns |

Each is rounded up for the army as a whole.

- **An army carries 24 rounds' worth** (two hours of fighting; twice that with Field Supply).
- **It loads itself** whenever it is next to an own garrison or within the support radius (6 tiles) of an own capital: from warehouses that supply (8.9), and then from the central inventory. A warehouse that supplies also fills armies within its own radius, far from any garrison, which makes it a forward depot. There is nothing to click. Fighting near home is therefore cheaper than fighting far away.
- **Without ammunition** a unit deals 40%. **Without shells** artillery does not fire. **Without fuel** vehicles deal 50% and move at half speed. A part-filled army gets the matching part.
- Retreating armies use nothing.
- **Capture:** when an army is destroyed, the largest army of the enemy in that battle takes half of what it carried. An army that goes into a building returns its supplies to the inventory; splitting and merging divide them by the number of units.
- Rules: `military/supply.ts`. The ledger follows the simulation with one `SUPPLY` transaction per update.

The starting grant contains no ammunition, so the first battles of a world are fought at 40% until somebody builds a factory (30.1).

## 14.10 Bombardment

An army with artillery can be ordered to fire from a distance at a building, an army or one side of a battle. It marches within range first if need be, and fires every 10 game minutes.

- **Range** is that of its shortest-ranged gun (field artillery 4 tiles, howitzer 5; +1 with Rangefinding).
- **One way, without luck.** The target answers only if it is an army that stands still, is in no battle and has artillery that reaches: it fires one volley back. A building's garrison on the defensive setting comes out and goes after the guns.
- Against units, half of the fire ignores the screen. Digging in and cover still apply. Against a battle only the chosen side is hit, and a player with an army on that side cannot choose it.
- Against a building the damage is that of an ordinary strike (16.2), from the guns alone, every 10 minutes, so at half the rate. A building destroyed from a distance yields no loot and nothing is captured: nobody is there to take it.
- Each volley uses shells. Without them the guns wait.
- A truce protects its holder from the guns, and whoever opens fire gives up their own. A battle, or any new order, ends the bombardment.
- Rules: `military/fire.ts`.

## 14.11 Surroundings

| Modifier | Effect | Condition |
|---|---|---|
| Forest | Soft units take 25% less; armour deals 25% less | Tile the army stands on |
| Hills | All take 20% less | |
| Mountains | All take 35% less; armour deals 40% less | |
| Dug in | 25% less taken; machine and anti-tank guns deal 50% more | Stood still for 1 game hour (30 minutes with Field Fortification) before the battle, and not moved since |
| Cover | 15% less taken by barracks and outposts, 40% by bunkers | Within 1 tile of an own one |
| Capital | Damage divided by 1.2 (16.6) | Within 6 tiles |

- **They multiply, and damage taken never falls below half.** Dug in (0.75), in hills (0.8), near a capital (0.83) already reaches the floor. The best cover and the best capital count; several do not add up.
- Surroundings count towards the strength of a side when luck is worked out (14.3).
- **Battle report.** Each round records what applied to each army, and the battle panel lists it. Without this a player could not learn why they lost.

## 14.12 Stances

One setting per army, chosen in advance, so that it works for a player who is offline. It can be changed during a battle and applies from the next round.

| Stance | Dealt | Taken | Other |
|---|---|---|---|
| Assault | +25% | +25% | Halves the enemy's dug-in protection |
| Standard | – | – | |
| Hold | -25% | -25% | Retreat losses doubled |

Assault digs an enemy out; hold buys time for reinforcements at the price of a harder escape.

## 14.13 Recovery (2026-12-31)

A building with `recovers` gets part of the losses of a battle back, if the battle is within its radius.

| Building | Whose losses | Which | What comes back |
|---|---|---|---|
| Field Hospital | Its owner's | Soldiers | 25% of them (40% with Antibiotics), as units inside it |
| Scrapyard | Anybody's | Guns and vehicles (`capturable`) | 40 iron and 10 copper for 50% of them |

- **The wounded do not return to the battle.** They wait in the hospital until they are moved to a garrison (12.2).
- **Counted over the whole battle.** A round often costs one or two soldiers, and a quarter of that is nothing. So each round brings what is due for all losses so far, less what has come already.
- **The nearest one gets them.** Several do not add up.
- **Losses of a retreat count as well,** but a building that falls takes with it what is inside.
- In the ledger the wounded go from the account of the army to that of the hospital, in the same `BATTLE_LOSSES` transaction as the dead. Scrap comes from the `battle` system account, where the wrecks have gone.

Rules: `military/recovery.ts`.

# 15. Retreat and pursuit

## 15.1 Retreat behaviour

Retreat is a repositioning order, not a teleportation or instant disengagement.

A player selects a retreat destination outside the battle radius.

The server:

1. Calculates a retreat movement order.
2. Calculates normal travel time using the army's movement speed.
3. Applies the retreating state.
4. Keeps the army vulnerable while it remains inside the engagement radius.
5. Applies additional retreat casualties when it successfully exits the engagement radius.
6. Removes the army from the battle.

Starting retreat does not automatically award victory to the opposing side.

Victory is awarded when all armies belonging to one side have left the engagement radius or been destroyed.

Suggested initial retreat casualty penalty:

```text
5% of surviving units
```

This should be configurable.

The penalty is applied once per army, not every time a proximity scan runs.

**Implementation (Milestone 6).**

- **Any move order given in a battle is a retreat.** The destination must be more than 2 tiles from the centre of the battle.
- On the way out the army takes damage but deals none. When it leaves, it loses 5% of its units, rounded up, but never its last one.
- **Fast units matter here (Milestone 8).** Another 5% is lost if the enemy has at least 1 flanker for every 5 retreating units. The total is halved if the retreating army has at least as many flankers as the enemy. The hold stance doubles it (14.12).
- Afterwards it cannot be drawn into a battle for 30 game minutes. Its enemies are still within 2 tiles at that moment, so without this it would be back in a battle at once.
- Stopping during a retreat means turning around to fight. There is no penalty for that.
- If the last enemy falls or leaves first, the army is on the winning side, keeps walking and pays no penalty.

## 15.2 Pursuit

Players can order an army to pursue another army.

A pursuit order tracks a target army.

The pursuing army continually adjusts its movement destination towards the target's predicted position.

The pursuit system should account for the target's movement speed.

If the pursuer reaches the engagement threshold, a new battle can form.

If the pursuer is slower, the target may successfully escape.

No complex pathfinding is required.

This mechanic should use the same movement calculations and proximity detection as ordinary movement.

**Implementation (Milestone 6).** `interceptLeg` aims at the point where the army can **meet** its target, not at where the target is now. The course changes only when the target's does, so nothing has to run in between. A target that cannot be caught on the way is followed to its destination. While a truce lasts, the pursuer waits beside its target. If the target disbands or enters a garrison, the pursuer finishes its walk. Since 2027-01-02 both go over land (12.8, *Meeting over land*).

## 15.3 Avoiding infinite battle duplication

When two armies disengage, close the original battle permanently.

If a pursuing army catches the retreating army, create a new battle.

Do not reopen completed battle records.

This preserves historical records and makes pursuit behaviour auditable.

# 16. Capital protection and military objectives

## 16.1 Capital radius

Each active capital provides:

- Land, where nobody else can build (6.4).
- A defensive bonus to the owner's armies.
- Access to the main inventory for stores nearby (8.9).

The capital does not prevent hostile movement.

Its land only restricts new buildings. The bonus and the supply of armies reach 6 tiles (`supportRadius`), whatever the terrain and wherever the borders are.

The rest of this section describes Milestone 7. The decisions behind it are in the [Milestone 7 plan](milestone-7-plan.md). All numbers are in `GAME_CONFIG.siege` and the building definitions, and none is tuned yet.

| Setting | Value | Meaning |
|---|---|---|
| `siege.range` | 1 | Tiles from which an army attacks a building |
| `siege.strikeMinutes` | 5 | Game time between strikes |
| `siege.damageRate` | 0.25 | Damage per point of siege power and strike |
| `siege.lootPercent` | 50 | Part of the contents that the destroyer takes |
| `repairCostPercent` | 80 | Cost of repairing 100% damage, compared with building anew |

## 16.2 Attacking a building

Any building of another player can be attacked, also one under construction. It takes an order (12.6): passing armies never harm a building.

```text
damage per strike = floor(sum(units * siege power) * damageRate)
```

1. The army stops within 1 tile. The owner is told.
2. If there are units inside, they come out (16.3), and the ordinary rules start a battle.
3. When no enemy is left, the army strikes every 5 game minutes, first 5 minutes after it began. No strikes land during a battle.
4. A relief army that comes within 2 tiles starts a battle, again by the ordinary rules. If the attacker wins, it goes back to the building by itself.

- **An attack belongs to the army; it is not a battle.** A battle ends when one side has no armies left, which is exactly when a siege begins. Making the building a participant would have needed exceptions in most battle rules, and a grave and a trophy for every ruined mine.
- **Rounding down makes small groups harmless.** Fewer than 4 infantry do no damage, so nobody can shut down an economy with single soldiers. An attack by an army that is too weak is refused (`ARMY_TOO_WEAK`), and one that becomes too weak gives up.
- **An attacker gives up its truce** (15.1). Otherwise it could besiege without anybody being able to fight it.
- Several armies can attack one building. Each strikes by itself.

| Army | Per strike | Outpost (150) | Barracks (200) | Capital (1000) |
|---|---|---|---|---|
| 20 infantry | 5 | 2 h 30 min | 3 h 20 min | 16 h 40 min |
| 10 tanks | 30 | 25 min | 35 min | 2 h 50 min |

**Fortified buildings (Milestone 8).** Against a capital or a bunker, units with a siege power below 5 do a quarter of their damage. Forty infantry need about 42 hours for a capital; 25 engineers or 5 howitzers, costing the same, need about 2 h 20 min.

## 16.3 Guards

Units stationed in a building come out as a new army when it is attacked, before the first strike. This works while the owner is offline.

- **All of them come out.** So do recruits, if their training is finished before the first hit stops it (16.5).
- **They go home.** When no enemy is left, they return to their building and are stationed again. The owner can give them other orders at any time.
- **This ends hiding in a garrison.** An army may still go inside, but an attack on the building brings it out.
- Which buildings can have guards is part of their definition (7.2).

## 16.4 Defensive setting

Barracks and outposts have a switch. While it is on, the units inside come out against every enemy army that comes within 2 tiles, pursue it (15.2) and fight. Afterwards they return.

- **Off at first, and private.** Only the owner sees the setting. Others would otherwise know which places to avoid.
- **A truce is respected.** An army that has just retreated is not targeted until its 30 minutes are over. Otherwise it could lure the units away without a fight.
- **Who is left alone:** armies that are retreating from a battle, and allies who have just won a battle beside the owner, until they get a new order.
- The moment an army enters the radius is calculated in advance, like any other encounter (13.2). Nothing is scanned.
- The radius is drawn on the map only while the building is selected and the setting is on (17.13).

## 16.5 Damage and repair

A building below full health is damaged. **Damaged buildings stop working** until they are repaired: no production, no jobs, no research.

- **Capitals keep working** (`worksWhileDamaged`): income, access to the main inventory, protection and defence bonus last until the capital is destroyed. If one hit switched off protection, a rival could build beside a capital at once. If it stopped the income, a player with nothing left could never pay for repairs.
- **Only the moment of the first hit is stored** (`damaged_at`). Production and jobs look at it when they are calculated (8.5). What was made before the hit stays, and can be collected.
- **Garrisons still hold units**, and the defensive setting still works. Construction continues, and the finished building is damaged.
- **Repair** is complete, and paid for when it is ordered:

```text
cost of each resource = ceil(construction cost * missing health / full health * 80%)
```

- Repairs are refused while an army with the order to attack the building is within 2 tiles (`UNDER_SIEGE`). Otherwise a rich defender could undo every strike as it lands.
- **It takes 20 minutes,** however great the damage (`construction.repairMinutes`; owner's decision, 2026-12-31), and occupies one of the player's builders (7.4). The building stays damaged until then.
- **A hit interrupts it.** The materials go back to the owner, who can order it again once the attackers are gone. The cost is then that of the new, greater damage.
- **Order of events:** when repairs and strikes are both overdue, the military simulation runs up to the end of each repair and then goes on with the building whole. The result does not depend on when the worker ran.
- Work continues where it stopped: a part-finished unit and a paused job keep their progress.

## 16.6 Defence bonus

The damage an army takes in a battle is divided by 1.2 while it is within the support radius (6 tiles) of an own, finished capital.

- The army's actual, interpolated position counts, measured again every round.
- Several capitals do not add up; the best one counts.
- **Why not raise the defence statistic by 20%?** It sounds the same, but defence has diminishing returns (14.3). It would save infantry 6% and cavalry 4%. Dividing the damage means the same for every unit.
- Buildings themselves get no bonus.

## 16.7 Destruction

At zero health a building is destroyed. In one transaction (`destroyBuilding`):

- **Half of the contents go to the destroyer** (owner's decision), rounded down per asset: goods to the player's closest keep, or else to the main inventory as far as they fit (8.13), and equipment to the army that struck the last blow, because units never enter the central inventory (12.2). What the building had produced and nobody collected is included.
- **Which units can be captured** is part of the unit definition (`capturable`): armoured cars, tanks and guns, but not soldiers or cavalry. In practice these are vehicles and guns waiting in a factory.
- **Coins in a bank are not part of this.** They are taken as the bank is damaged, not when it falls, so a raid that is driven off still pays:
  - Each hit takes coins in proportion to its damage. Tearing down a whole bank yields **half of what was in it** (`money.raidPercent`), however many hits that takes.
  - They are in the attacker's accounts at once. What those have no room for stays in the bank.
  - **Shelling from a distance takes nothing** (14.10), and a bank that guns have damaged yields less to those who come after.
  - What is left when the bank is destroyed is lost.
- **The rest is lost**, and so is a running job.
- The building's asset leaves its owner through the ledger and is retired. The row stays as a record, with the time and who did it.
- Its tile, deposit, protection, access to the main inventory and bonus are gone at once, so others can build there. This is how a player expands into land that a rival capital protected.
- The owner's next capital is free if this was the last one (7.2).

Players can also take their own buildings down (7.8).

## 16.8 Buildings that shoot (Milestone 8)

Defensive fire, so that an offline player is not helpless against small raids.

| Building | Fires at | Attack soft / armoured | Needs |
|---|---|---|---|
| Watchtower | enemies within 3 tiles, every 5 min | 50 / 0 | nothing |
| Bunker | the same | 80 / 80 | soldiers inside or an own army within 1 tile, and 1 shell from the central inventory per volley |

- It fires at the nearest enemy army it may target: not one protected by a truce or safe conduct (10.5), not one that is retreating, and not an ally it has just won beside.
- A damaged building does not fire.
- A watchtower kills about one soldier every 15 minutes: annoying to a raid, nothing to an army.

# 17. Client interface and presentation

## 17.1 General layout

The browser client should combine Phaser with React.

Phaser owns the world canvas.

React owns the management interfaces.

The map fills the screen and everything else floats over it. On a large screen:

```text
┌──────────────────────────────────────────────┐
│ Pinned goods / Builders      Collect / Clock │
├──────┬────────────────┬───────────┬──────────┤
│Build │                │           │ Overview │
│Bldgs │  One window    │    MAP    │ or what  │
│Stores│  (if opened)   │           │ is       │
│Army  │                │           │ selected │
│Resrch│                │           │          │
│Trade │                │           │ Map      │
│      │                │           │ buttons  │
└──────┴────────────────┴───────────┴──────────┘
```

The layout for phones and tablets, and the rules that all panels follow, are in 17.18.

## 17.2 Map functionality

The initial map must support:

- Zooming.
- Panning.
- Selecting tiles.
- Selecting buildings.
- Selecting armies.
- Selecting battles.
- Displaying borders and the land of each player.
- Displaying the radii of a selected building.
- Displaying resource deposits.

The camera should support multiple zoom levels.

At high zoom, show terrain detail and individual structures.

At low zoom, simplify visual representation.

**Implementation (transition plan stage 1, 2027-01-01).** Three levels of detail (`game/lod.ts`), by zoom:

| Level | Zoom | Drawn |
|---|---|---|
| Near | 50% and more | Everything. Deposits and products only in the detail view (17.18) |
| Middle | 25% to 50% | No resource icons, products, builders or small name plates |
| Far | below 25% | The overview of the terrain (6.7), and one symbol for each group of buildings, in the colour of their owner and with their number. Borders, but no circles |

The client works out the groups (`game/clusters.ts`) from the player's own buildings and, for those of others, from counts that the server sends for squares of 4 x 4 tiles (21.1). From far away the armies of others are not shown, except those on their way to a chunk with a building of the player. An order given from there to a place where somebody else has a building can therefore be a plain march: nobody knew yet what stands there.

**Borders (2027-01-02).** All land has a light tint and a border in the colour of its owner, at every level of zoom. Lines are smoothed from the edges of the tiles and lie inside the land they belong to, so the borders of two neighbours run side by side. A glow on the inner side shows which side is meant. The circles of a capital are drawn only while it is selected.

- **By zone.** Each zone of 32 x 32 tiles (6.4) is drawn by itself (`rendering/LandLayer.ts`), and again only when it or a zone next to it changes. Its lines (`map/borders.ts`) meet those of the next zone exactly, because both come from the same tiles.
- **The tint** has one pixel for each tile, in pictures shared by 225 zones, which the graphics card smooths.
- **Lines are triangles** that the graphics card draws together. They keep their width on screen, so they are made for a level of zoom, in half steps of doubling. From further away they have fewer points, and are never more than about a third of a pixel off.
- **Only zones in view are made,** for at most 4 ms in each frame. Until the new lines are ready, the old ones stay.
- In a made-up world of 1024 x 1024 tiles with 2,000 capitals, a zone takes 0.2 ms (0.8 at most), and all 1,004 zones take 0.18 s, spread over frames. From far away 58,000 points remain of 212,000.
- While an outpost or capital is placed, the map shows the land it would win, and the banner counts it or warns that there is no connection.

## 17.3 Army representation

Armies are displayed as simple icons.

Their visual size can scale logarithmically with total unit count.

For example:

```text
icon_size =
    minimum_size
    + scale_factor * ln(1 + unit_count)
```

This prevents massive armies from consuming excessive screen space.

Army icons should support:

- Selection.
- Composition inspection.
- Movement destination indicators.
- Movement trails or lines.
- Current status indicators.
- Owner identification.

Clicking an army opens its card. How this was built is in 17.10 and 17.18.

The icon also shows the size tier of 12.3, as a crowd that grows with it: two soldiers for a team, four for a squad, and further on more soldiers and more flags. The number of figures is a symbol, not a count.

### Player colours (owner's decision, 2026-12-31)

Every player has a colour of their own, the same on everybody's screen. It is used for building flags, capital circles, name plates, armies and their routes, builders, the sides of a battle, and the mark beside a player's name.

- **The server stores a number, not a colour** (`players.colour`): the lowest free one at registration. It is sent along wherever an owner is named, as `ownerColour`. The palette is presentation, so it lives in the client (`game/colours.ts`).
- **The palette has 16 colours,** one for each player of the MVP, chosen to stand out from the terrain and to be readable as text. With more players, colours are used again.
- **Sprites are made grey and then tinted.** The client removes the colours of the armies and builders sheets once, when it loads them (`game/assets/greyscale.ts`), and makes their lightest pixel white. Phaser then tints each sprite; the menus do the same in CSS (`AssetIcon` with `colour`). White takes the full colour and black stays black, so one drawing serves every player, and art of any colour can be used.
- Own things no longer have a colour of their own. The mark beside your name in the top bar shows which is yours.

## 17.4 Battle representation

A battle should have a single map representation.

The icon can display:

- Two opposing sides.
- Approximate force size.
- Player ownership.
- Current battle status.

Side indicators can scale based on aggregate unit quantities.

Selecting the battle opens a detailed interface containing:

- All participating players.
- Armies on each side.
- Unit compositions.
- Casualties.
- Battle history.
- Next resolution time.
- Available reinforcement actions.
- Retreat controls.

The client can animate battle indicators or provide simple graphical effects, but these visuals must not determine the actual outcome.

How this was built is in 17.11.

## 17.5 Future graphical simulation

The architecture should eventually allow battle presentation to be replaced with:

- Individual sprite-based units.
- Formations.
- Non-deterministic graphical movement.
- Animated projectiles.
- Visual casualty representations.
- Client-side battle scenes.

These representations can be generated from authoritative battle state and combat events.

They do not need to reproduce the underlying combat calculations exactly.

The actual outcome remains server-determined.

## 17.6 Art conventions and asset manifest (provisional, Milestone 2)

Final art has not been chosen. These conventions keep the placeholder art swappable without code changes:

- **Tile size: 32 × 32 px.** Resource icons: 16 × 16 px.
- **Spritesheets, not individual images.** One sheet per category (`tiles/terrain.png`, `icons/resources.png`, `icons/items.png`, `icons/units.png`, `buildings/buildings.png`, `armies/armies.png`, `convoys/convoys.png`, `builders/builders.png`, `battles/battles.png`, `trophies/trophies.png`) under `apps/client/public/assets/`. Frames are laid out left to right, top to bottom.
- **Asset manifest** (`apps/client/public/assets/manifest.json`) maps definition ids to frame numbers, per sheet, together with the frame size. The client loads the manifest first, validates it with Zod, then loads the sheets it lists.
- **To replace art:** drop in new PNGs and update the manifest's `image`, `frameWidth`/`frameHeight` and `frames`. No code changes are needed.
- **Missing art degrades visibly, never fatally.** A terrain with no frame renders as an empty tile, and a resource with no frame is skipped. A building with no frame still shows its owner flag.
- **Buildings** are 32 × 32 px with a transparent background, one frame per building id, plus the frame `under_construction` used for any unfinished building.
- **Armies** (Milestone 5) are 32 × 32 px with one frame per size tier: `army_team`, `army_squad` and so on (12.3). The front row stands on the army's position, at the middle of the bottom edge. The picture shows the size, not what is in it, because composition is private. A missing frame falls back to the first one.
- **Builders** are 16 × 16 px and face right, with their feet at the bottom edge. Three poses: `builder_stand`, `builder_walk` and `builder_work`.
- **Convoys** are 32 × 32 px with one frame, `convoy`, facing right. They all look the same, because what is inside is a secret.
- **Colours of armies, convoys and builders are ignored:** the client turns these sheets grey and tints them in the colour of the player (17.3). Use light tones for what should take the colour and dark ones for outlines.
- **Battles** (Milestone 6) have one 32 × 32 px frame, `battle`, centred on the place of the battle.
- **Placeholder art is generated** by `pnpm assets:placeholder`, a dependency-free PNG writer in `tools/`. It only writes files that do not exist yet, so real art is safe. Delete a file to have it generated again.
- **Presentation stays in the client.** Colours, frames and sprites are never part of shared game definitions.
- **Menus use the same art as the map** (Milestone 4). React cuts icons out of the spritesheets listed in the manifest, so new art changes both. Item and unit icons are 16 × 16 px.

## 17.7 Map client implementation (Milestone 2)

- **React ↔ Phaser** communicate only through a typed `GameBridge` event channel.
  - Phaser → React says what the player points at, selects or aims at (`tile.*`, `army.*`, `order.*`, `place.chosen`), and the zoom.
  - React → Phaser says what to draw and where to look (`view.*`).
  - Phaser decides nothing about game state. It renders the server snapshot and reports what the player points at.
- **Loading** (since transition plan stage 1): after login the client fetches `/api/world` and the overview, and then the chunks that are in view or that a card needs (6.7). `WorldMapData` holds them, and each chunk has its own tile layer.
- **Camera:**
  - drag to pan (a press only becomes a drag after 5 px, so clicks stay precise);
  - the mouse wheel zooms towards the cursor;
  - two fingers zoom and move the map on a touch screen: what is between them stays between them. The gesture never counts as a tap, and the finger that stays down goes on dragging;
  - WASD/arrow keys pan (ignored while typing in a form), and +/− step through the zoom ladder 8%–300%. Zooming out ends at 25%, or where the whole map fits if that is further out;
  - "Whole map" fits the world in view;
  - the centre of the view is clamped to the world, so the map can never be lost off-screen.

  The camera maths (screen ↔ world, zoom-at-point, clamping) is pure and unit-tested.
- **Low-zoom simplification:** see 17.2. Tiles with several deposits show their icons in quadrants.
- **Selection:**
  - Clicking a tile outlines it in gold and opens its card. It reads the chunks and buildings the client already has, so it opens instantly. From far away it asks for the place first.
  - The card shows the terrain, its construction rule and the deposits with their grade multipliers.
  - Hovering shows a white outline and a readout in the corner, taken from the local snapshot.

## 17.8 Economy and building client (Milestone 3)

- **Top bar:** pinned goods, builders and the game clock (17.18). Coins and pinned goods are the full totals, over all accounts and all stores; the tooltip says what can be spent, and what is in warehouses. Beside a cost, *Goods from* and *Coins from* choose what pays; what it lacks is red. Administrators get speed and pause controls in the player menu until there is an administration interface.
- **Building card:** an own building shows construction progress, or its rate, contents and Collect. A building whose goods no store takes says so. Another player's building shows only its type, owner and construction progress.
- **Map:** building sprites, construction progress bars, capital circles and owner flags in the colour of the player (17.3). Flags keep a minimum size on screen, so buildings stay visible when zoomed out.
- **State flow:** a command goes to the REST API; resulting changes come back in the response and over the socket. The client reloads its game state on every reconnection, so missed events do not matter. When several loads overlap, only the newest is applied.
- **GameBridge** gained `view.buildings` and `view.clock`. State events are replayed to late listeners, so it does not matter whether React or the map is ready first.

## 17.9 Research and manufacturing client (Milestone 4)

- **Research** shows the current project with its progress, and every project with its cost, estimated time, effect and what it still needs, as a tree (17.18).
- **Production:** the card of a factory or barracks shows its recipes as slots with a quantity, or the running job. A factory holding units offers to move them to a garrison in range.
- Progress bars and estimates run on the game clock in the browser. They use the engine's own functions, and the server still decides every command.

## 17.10 Armies, resource bar and storage alerts (Milestone 5)

- **Armies on the map** (`game/rendering/ArmyLayer.ts`) are drawn by size tier, in the colour of their owner (17.3). Each keeps its sprite and is moved every frame. Size grows with the logarithm of the unit count, with a minimum on screen so that armies stay visible when zoomed out.
- **Routes** are lines to the destination, shown for all own moving armies and for any selected one.
- **Selecting:** armies come before the tile beneath them. Several can stand in one place, so clicking again goes to the next army and finally to the tile. The card of a tile also lists the armies on it.
- **Orders** are described in 17.18. Clicking a tile with a building aims at its centre, and means going inside or attacking (17.13).
- **Army card:** name, status, orders, units, speed and time left. One dialog deploys, splits, merges and stations. Other players' armies show owner, size and route.
- **Resource bar:** three resources that the player pins in Stores, starting with wood, iron and copper. Clicking one opens it there. Showing the largest three instead would reshuffle the bar as amounts change, and hide the scarce ones. Pins are part of the player's preferences on the server (20.1), so they are the same on every device.
- **Full storage** shows a small amber mark on the building on the map, for producers and, since 2027-01-02, for stores without any room. The browser works out the moment from the production rate, so no messages are needed. The mark stays until the storage is emptied: once the server reports a full storage, the clock of the browser no longer matters.

## 17.11 Battles and capital names (Milestone 6)

- **Battles on the map** (`game/rendering/BattleLayer.ts`): one marker per battle in progress, with a bar that compares the two forces. It stands for every army fighting in it. Retreating armies are drawn as usual. The marker never gets smaller than 26 px on screen.
- **Colours:** a side has the colour of the player's own armies if they are on it, and otherwise that of the owner of its first army (`sideColour`).
- **Selecting:** a battle comes before armies, and armies before the tile. Clicking again goes to the next.
- **Battle card:** time to the next round, both sides with their armies, losses, the latest rounds, and sending one's own armies. Players who are not involved choose a side; participants can only reinforce their own.
- **Army card:** Retreat (choose a destination, or right-click the map) and "Turn and fight" in a battle. On another player's army: Pursue. A truce is shown with its remaining time.
- **Army section:** also lists all battles in progress and the player's last 20 finished ones.
- **Capital names** (`game/rendering/NamePlates.ts`): a plate above each named capital that is the same size at every zoom level. Plates are drawn below armies, which often stand beside a capital. Plates of capitals close together can overlap when zoomed out.
- **GameBridge** gained `view.battles`, `view.selectBattle` and `battle.selected`.

## 17.12 Graves, trophies and small screens

- **Graves** (`game/rendering/GraveLayer.ts`): every finished battle leaves a gravestone on the map, visible to everyone. The server lists the latest 50, so older graves disappear by themselves.
- Selecting a grave opens the battle record, and the record leads back to the grave. **"Honor the fallen"** takes the grave off that player's own map. For now it does nothing else. The record stays available in the Army section and through the trophy.
- **Clearing is private.** The server remembers honored graves per player (`honored_graves`, since Milestone 7), so they are gone on every device of that player and stay on everyone else's map.
- **Selecting:** a battle comes first, then armies, graves and the tile.
- **Trophies** have a tab in Stores, with their story and a link to the battle record. Records too old to be listed are fetched when opened.
- **Small screens** have a layout of their own (17.18).

## 17.13 Sieges, damage and guards (Milestone 7)

- **Health bars** (`WorldScene.drawBar`): a bar at the foot of every damaged building, drawn like the construction bar and visible to everyone. It is green above 60%, orange above 30% and red below. On a building under construction it sits above the construction bar.
- **Orders by destination** (`game/orders.ts`): with an own army selected, the chosen tile decides the order. An own garrison means going inside, a rival's building means attacking it, and anything else means walking there. Before the click the banner says which it will be, and how long the journey and the siege take.
- **Building card:** health, who is attacking, the cost of repair with its button, and for a rival's building an Attack button with a choice of army and the time it would need. Barracks and outposts have the switch "Attack every enemy within 2 tiles".
- **Defensive radius:** drawn like the capital's, but only for the selected building and only while the switch is on.
- **Buildings section:** damaged buildings come first, and those that stand still say so.
- **Battle card:** "+20% defence near a capital" beside the armies that have it.

## 17.14 Builders and projects (2026-12-31)

- **Builders are decoration** (`game/builders.ts`, `rendering/BuilderLayer.ts`). The server only knows projects (7.4); each client makes up a builder for every project in progress, of all players. Nothing waits for them, nobody can click on or attack them, and two players may see them in different places. They wear the colour of their owner.
- **What they do:** leave the owner's nearest capital when the project starts, walk straight to it, and go round the corners of the tile, one every 3 minutes. Afterwards they go to the nearest project of the same owner that has no builder, or home, where they disappear. Without a capital they appear at the site.
- **They move in game time**, so they keep up with a faster clock and stand still during a pause. Because the walk begins at the start of the project, a player who logs in later finds them already at work.
- They are hidden below 50% zoom, where they would be specks.
- **Projects** show their progress, or when a builder will be free, on the building's card and in the Buildings section. The top bar and the Build section say how many builders are at work. On the map, a blue bar shows the progress of repairs.

## 17.15 Trading, farming and battle depth (Milestone 8)

- **Trade** section, with a badge for offers that wait for an answer: incoming offers (with a choice of where units come from and go to), own open offers, the last closed ones, and a form for a new offer.
- A house shows its people and whether they are fed; the Build section says what a building needs and what cover or fire it gives.
- The army card has the stance, supplies and wounds of an army, and a bombard order for artillery. The battle card lists the conditions of the last round.
- Enemy compositions, supplies and stances are not sent to the client.

## 17.16 Logistics and the market (2026-12-31)

- **Stores** section: every warehouse with what is in it, shipping between them, and own convoys with their load and time left (17.18).
- **Warehouse card:** contents, room, name, the two switches, and Ship and Fill, which open the shipping tab with this warehouse on one side.
- **The warehouse's circle** is drawn only while it is selected.
- **Added with stage 6 (2027-01-02).**
  - The card of a building has "Deliver to" and "Draw from", if there is a store in range to choose. It says when that store is full or damaged. The store is chosen from the list, or on the map with the button beside it (17.18).
  - **The destination of a shipment follows the map:** pressing an own store while the shipping tab is open makes it "To" (owner's request). The window stays open.
  - **The shipping tab sends once or on a schedule.** A schedule takes the chosen goods and an interval. "More options" opens the full form with them filled in: amounts beyond what is there now, what stays behind, and an escort. If one of the stores is too small for schedules, the tab says so, instead of hiding the choice. The Convoys tab lists the schedules with their next departure and what went wrong last, and says how many convoys are in use.
  - An escort is chosen when goods are sent, if an army stands beside the store; or with "Escort" on the card of a convoy, or by ordering an army to it on the map.
- **Convoys on the map** (`ConvoyLayer`) are carts in the colour of their owner, with a line ahead of the player's own. Selecting a foreign one offers a raid with one of the player's armies; the army card has the switch for raiding whatever comes close.
- **Market tab:** prices, their change in 24 hours, stock and holdings; a chart of the chosen commodity over 24 hours, 7 or 30 days, which ends at the price of this moment; and an order form that lists every store with what it has. On phones, the chart and the order come above the list. The chart is plain SVG (`components/PriceChart.tsx`), not a library. The client works out the total with the same rules as the server.
- **Trade offers:** open listings of other players, "Anyone" as the recipient, and the store on each side.
- **Tags in recipes** show as the picture of their first member with the name of the tag; the tooltip lists what counts.

## 17.17 Abilities of buildings (2026-12-31)

- **Abilities describe themselves** (`game/abilities.ts`): the Build section and the building card derive their lines from the definition, so a new building with a new mixture of abilities needs no work in the client except a picture.
- **A building lists the help it gets**, such as "+25% production (Apiary)", but only help that makes a difference to it. Durations and rates include it.
- **The circle of a selected building** shows how far its ability reaches.
- **What a radio tower hears** appears on the cards of foreign armies, garrisons and convoys, and says where it comes from.
- The museum has forms to put trophies on display and to take them back.

## 17.18 Interface overhaul (2027-01-01)

The whole interface was redesigned at the owner's request, first of all inventories, logistics and army management, and for phones. The reasons per feature are in [ui-plan.md](../ui-plan.md). No rule, route or event of the server changed. This section describes the frame that everything in 17.8 to 17.17 now stands in.

### Principles

1. **The map stays usable.** Whatever has to be chosen on the map takes the panels away and leaves one banner, which says what a click will do.
2. **One anatomy.** Whatever is selected has the same card (`ui/Card.tsx`): picture, name, status, a row of orders, then details. Every section is the same window with tabs (`ui/Window.tsx`).
3. **Things are slots.** Goods, units and trophies are the same square with a number (`ui/Slot.tsx`): press to choose an amount, double-click or drag to move all of it.
4. **Act where you look.** A list has the obvious order in its row, such as Collect, Repair or March.
5. **Rules on request.** Explanations are behind an "i". Numbers that matter to the decision stay in sight.
6. **Dragging is never the only way.** Everything that can be dragged can also be pressed, and reached with the keyboard.

### Sections

Six, with the keys 1 to 6, instead of a menu for every subsystem:

| Section | Holds |
|---|---|
| Build | Every building by purpose, with cost and time. Those that cannot be built say why |
| Buildings | Every own building and what it is doing. Damaged, full and idle ones first, counted in a badge |
| Stores | Goods by store, Ship, Convoys, Trophies, History |
| Army | Armies and garrisons, unit statistics, battles |
| Research | A tree that is laid out from the prerequisites (`game/techTree.ts`); a grouped list on small screens |
| Trade | Market, Offers, New offer (a table with two sides), Past |

### Layouts

`state/useLayout.ts` and `styles/layout.css` share one media query.

- **Large screens:** a rail on the left, the window beside it, and the card of what is selected at the right. With nothing selected, the right side has the **overview**: what needs the player, armies, and what is under way. A wide window and a card stand side by side from 1360 px; below that, opening one puts the other away.
- **Compact** (up to 640 px wide, or up to 1023 px if the screen is higher than 520 px): the sections are a bar at the thumb, windows cover the map, and the card is a **sheet** at the bottom. The sheet first shows only name, status and orders; it is pulled or tapped open for the rest.
- **Phones on their side** are wide but low. They keep the arrangement of large screens, with narrow bars.
- **Insets** (`state/useInsets.ts`): the panels tell the map how much of each edge they cover, so that "show on the map" puts things in the middle of what is left, and the map moves only if something is hidden.

### Orders on the map

- March, a drag from the army to the target, or a right-click with an army selected.
- The target decides the order (`orderFor`), and the banner says which it is, how far, how long, and for a siege how long that takes (`previewOrder`).
- **A mouse click gives the order at once,** because the preview followed the pointer. **A finger cannot hover, so a tap only sets the target** and a button gives the order. A drag, and a battle where the side is still open, are confirmed as well.
- From the other end, "Attack", "Raid", "Pursue" and "Join" on a target list the own armies, soonest first (`MissionDialog`).

### Building

- **The building comes first, then the tile.** While choosing, everything that is not possible is dark, and the deposits show by themselves. A tile that is refused says why. The browser checks each tile with the engine's `validatePlacement`; the server decides.
- Tile first still works: the card of an empty tile offers what can stand on it.
- Deposits are hidden otherwise, except in the detail view.
- A player without buildings sees one banner: found your capital.

### The detail view and supply lines (2027-01-02, owner's request)

One button on the map, or the Alt key alone, turns on the detail view, after the "alt-mode" of Factorio. The browser remembers it. It shows:

- **deposits**, as the prospecting button did before;
- **which way goods go** between the player's own buildings, with an arrow in the middle of each line;
- **what a building is making**, as an icon over its middle: the output of its recipe, or the crop or deposit that was chosen. A building that always makes the same, or nothing at the moment, has no icon.

| Line | Means |
|---|---|
| Green | To the store that the building delivers to (8.14) |
| Red | From the store that it draws from |
| Blue | A convoy schedule (8.15), also while it is paused |
| Thin and faint, green or red | Nothing was chosen: the nearest warehouse that collects, and every warehouse in range that supplies (8.9) |

A building without a green line keeps its goods until they are collected by hand. Only own buildings have lines and icons: the client does not know these things about others (21.1).

- **Without the detail view**, a selected building shows the lines to and from the stores that were chosen for it, half transparent.
- **Choosing a store on the map** (mode `link`): the banner asks, the stores in range are marked, a circle shows the range, and the same dashed line and reticle as for the orders of armies (`rendering/aim.ts`) follow the pointer. One press decides, with a finger too, because a link costs nothing and can be changed at once. "Automatic" in the banner removes the link.
- **Cost.** The client works out lines and products (`game/links.ts`) when the player's buildings or schedules change, not per frame. All lines are one object (`LinkLayer`), drawn again only after a change or zooming. Icons (`ProductLayer`) are plain images that exist only once the view has been used; only the sign of a building that changed is made again, and those out of view are hidden. Icons and deposits show at the near level only, lines also at the middle one (17.2).

### Stores and shipping

- **The goods follow the map (2027-01-02, owner's request).** Pressing an own store on the map shows its goods, and pressing anything else shows the main inventory. The window stays open, as it does for the destination of a shipment; on screens below 1360 px the card of what was pressed waits behind it until the window is closed. It also works while the window is closed, which is the usual case on a phone. Armies, convoys and battles change nothing.
- **Limits (8.9) are set where the goods are:** choose a store, then an item, then an amount with the same slider and shares as at the market. In a slot, the limit is at the bottom left in red, opposite to what is there. Limited goods stay in the list when there are none, and what the player has elsewhere can be picked from "Limit something else". The goods on the card of a store lead to the same place.
- **The history shortens numbers** of 10,000 and more (379K), also in the descriptions. The exact number is in the tooltip. The server tariff (9.8) is called "Server Tax" there.
- Goods of all stores together, or of one. **Only goods that the player has are shown** (owner's decision, 2027-01-01): not in any filter, and not by searching. What a player has never had stays out of sight. The market, and what is asked for in a trade, list everything, because there the point is to get what one does not have. The details of a good say where it is, what it is used for and how fast it comes in.
- **Ship** has the store of departure on one side and the shipment on the other. The footer says whether the goods are carried over at once or take a convoy, how long it takes, and whether there is room.
- The deploy, split, merge and station forms became one dialog with a row per kind of unit (`TroopsDialog`).

### Look

Ink-blue slate and brass, so that the interface stands apart from the green and sand of the map. All colours are variables in `styles/theme.css`. Fonts are those of the system, with a narrow DIN-like one for headings and numbers. No dependency was added.

### Keys

1 to 6 open the sections, Alt alone turns the detail view on and off, M chooses where the selected army goes, Enter confirms what was chosen on the map, and Escape goes one step back: out of a choice, then the window, then the selection.

# 18. Database design

The following is the recommended logical schema. It is not intended to be a complete SQL definition, but should be sufficiently specific to guide implementation.

## 18.1 Player tables

### players

```text
id
username
email
password_hash
created_at
last_login_at
status
```

### player_settings

```text
player_id
display_name
preferences
```

### Implementation notes (Milestone 1, migration `0000_initial_schema`)

**players**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | `gen_random_uuid()` |
| username | text | Unique **case-insensitively** via a unique index on `lower(username)`: "Bob" and "bob" cannot both exist, even under concurrent registration. |
| email | text, nullable | Not collected at registration in the MVP. |
| password_hash | text | Self-describing `<scheme>$<data>` (see section 20.1). |
| role | enum `player_role` (`player`, `admin`) | Default `player`. Gates the administration routes (section 20.9). |
| status | enum `player_status` (`active`, `suspended`) | Suspended players cannot log in, and their existing sessions stop working at once. |
| colour | integer, unique, from 1 | Number of the player's colour (17.3; migration `0016`). Registration takes the lowest free one under a table lock, so that players who register at once get different ones. |
| created_at, last_login_at | timestamptz | Wall-clock times. |

**player_settings**: one row per player, created in the same transaction as the player. `display_name` defaults to the username, and `preferences` is `jsonb` (default `{}`).

**sessions** (new; backs the server-managed sessions in section 20.1)

| Column | Type | Notes |
|---|---|---|
| id | text PK | SHA-256 hex digest of the session token. The raw token exists only in the player's cookie. |
| player_id | uuid FK → players (cascade) | Indexed. |
| created_at, last_seen_at, expires_at | timestamptz | `expires_at` is indexed for purging. |
| user_agent, ip_address | text, nullable | For administration and debugging. |

Account and session timestamps are **wall-clock** times. They record real-world events (when someone registered or logged in), not game rules, so the game clock (section 5) deliberately does not apply.

## 18.2 World tables

### worlds

```text
id
name
width
height
configuration
created_at
```

The MVP only needs one world.

**Milestone 7** (migration `0010_sieges`) adds `military_updated_at`: up to when the military simulation has run. Defensive buildings need it to know since when an army near them has been there.

### world_tiles

```text
id
world_id
x
y
terrain_type
```

Unique constraint:

```text
UNIQUE(world_id, x, y)
```

### tile_resource_deposits

```text
id
tile_id
asset_definition_id
abundance_grade
remaining_quantity
```

Remaining quantity can initially be nullable or unused.

### Implementation notes (Milestone 2, migration `0001_world_and_tiles`)

- `worlds` gains a unique text `key` (e.g. `alpha-world`), used to find the map source and in tooling. The server hosts the world named by `WORLD_KEY`.
- `world_tiles.id` is a `bigint` identity. `terrain_id` is a text key into the terrain definitions (the spec's `terrain_type`). Definitions live in code, so there is no foreign key; the import validates them instead. `UNIQUE(world_id, x, y)` and a non-negative check on coordinates are enforced.
- `tile_resource_deposits` stores `resource_id` and `abundance_grade_id` as definition keys, with `UNIQUE(tile_id, resource_id)`.
  - It uses `resource_id` rather than the spec's `asset_definition_id`, because asset definitions do not exist until Milestone 3.
  - The plan is for asset definitions to be keyed by the same stable id (`iron`, `wood`, ...), so no data migration is needed.
  - `remaining_quantity` exists but is unused (no depletion in the MVP).
- There is no table for territory: land is derived from buildings (6.4).

## 18.3 Asset tables

### asset_definitions

```text
id
code
name
category
asset_class
is_tradeable
is_stackable
properties
```

### asset_accounts

```text
id
account_type
owner_reference
created_at
```

### asset_balances

```text
id
account_id
asset_definition_id
quantity
```

Unique constraint:

```text
UNIQUE(account_id, asset_definition_id)
```

### asset_instances

```text
id
asset_definition_id
account_id
instance_properties
status
created_at
```

### asset_transactions

```text
id
transaction_type
actor_player_id
reference_id
description
created_at
```

### asset_journal_entries

```text
id
transaction_id
account_id
asset_definition_id
quantity_delta
unique_asset_instance_id
```

Use indexes on account IDs, asset definitions and transaction references.

### Implementation notes (Milestone 3, migration `0002_game_clock_and_assets`)

- `game_clocks`: one row per world (`world_id` is the key), see 5.4.
- `asset_definitions.id` is the text code itself (`iron`, `mine`), so there is no separate `code`. It adds `source` and `retired_at`.
- `asset_accounts` replaces `owner_reference` with `owner_player_id` (PLAYER accounts only) and `system_key` (SYSTEM accounts only), and adds `world_id`. A check constraint ties them to the account type.
- `asset_balances` is keyed by (`account_id`, `asset_definition_id`) with `CHECK (quantity >= 0)`. Quantities are whole numbers (`bigint`).
- `asset_transactions` adds `world_id`, `reference_type` and `game_time`.
- `asset_journal_entries` has a trigger that rejects updates and deletes, and `asset_transactions` one that rejects updates.
- Since migration `0035_goods_leave_the_journal` the journal has only coins and unique assets (9.5). `goods_movements` is keyed by player and transaction, and has the net change of the main inventory as JSON. `goods_flows` is keyed by world, owner (a player, or the world itself), day, type of transaction and asset, with `gained` and `lost`.

## 18.4 Building tables

### buildings

```text
id
asset_instance_id
building_type
owner_player_id
inventory_account_id
world_id
tile_x
tile_y
health
status
construction_started_at
construction_completes_at
last_production_at
created_at
```

Indexes:

```text
INDEX(world_id, tile_x, tile_y)
INDEX(owner_player_id)
INDEX(building_type)
```

### building_effects

Can be introduced as a separate table or derived from definitions.

This should support future building bonuses without hardcoding every interaction.

### Implementation notes (Milestone 3, migration `0003_buildings_and_events`)

- `buildings` adds `deposit_id`, the deposit a mine or lumbermill works.
- `status` is `under_construction`, `active` or `destroyed`.
- The tile index is **unique** among buildings that are not destroyed, and so is `deposit_id`.
- `owner_player_id` is a copy of the asset instance's holder, for fast queries. The two must change in the same transaction; `ledger:verify` checks that they agree.
- `building_effects` is not needed: effects come from the definitions.
- Milestone 6 (migration `0006_building_names`) adds `name`, used for capitals only.
- Milestone 7 (migration `0010_sieges`) adds `damaged_at` (the first hit since the last repair), `destroyed_at`, `destroyed_by_player_id` and `defensive`. Checks ensure that exactly the destroyed buildings have a time of destruction and no health.
- Migration `0013_continuous_recipes` adds `continuous_recipe_id` (11.2).
- Migration `0014_building_projects` adds `repair_started_at` and `repair_completes_at`. Like `construction_started_at`, the start is in the future while the project waits (7.4).

**Implementation (Milestone 8).** `buildings` has `population` (7.5) and `next_fire_at` (16.8).

**Logistics overhaul.** Migration `0023_farming` adds `crop`, and `0024_warehouses` adds `auto_collect` and `auto_supply`. What a warehouse holds is the balance of its inventory account.

**Free foundings (2027-01-01, migration `0028_building_foundings`).** `building_foundings` holds one row per world, player and building type: how many of that type the player has founded for free. It is only counted up, in the transaction that founds, so neither selling nor losing a building takes a founding back. The migration filled it from the `FOUNDING` transactions of existing worlds. It is not in `player_settings`, which players can change.

**Additions of 2027-01-02.** `buildings` has `paid_cost` (what was paid, null for a building from before it whose cost is the list price) and `dismantled` (taken down by its owner), from migration `0038`. `player_research` has the status `queued` and `queue_position` (migration `0037`).

## 18.5 Military tables

### unit_definitions

```text
id
asset_definition_id
name
health
attack
defence
mobility
siege_power
properties
```

### armies

```text
id
asset_instance_id
owner_player_id
inventory_account_id
world_id
start_x
start_y
destination_x
destination_y
departure_game_time
arrival_game_time
movement_status
active_battle_id
pursuit_target_army_id
created_at
```

### military_building_data

```text
building_id
garrison_account_id
recruitment_settings
```

The unit quantities are maintained using the asset account balances.

**Implementation notes (Milestone 4).** `unit_definitions` and `military_building_data` are not needed. Units are defined in code, and a garrison is simply the building's inventory account.

**Implementation notes (Milestone 5, migration `0005_armies`).** `armies` differs from the suggestion:

- `name` is plain text (12.3); `status` is `active` or `disbanded`. The name replaced a `number` in migrations `0016` and `0017`. Armies that existed then were named by number and size, such as "3rd Platoon", and disbanded ones kept "Army 3" for old battle records.
- There is no `movement_status`, since it follows from the times (12.4), and no `asset_instance_id`, because armies cannot be traded and are not in the list of unique assets (9.1).
- The times are game time, and a check ensures that arrival is not before departure.
- `pnpm ledger:verify` also checks that every active army has units and no disbanded one does.

**Implementation notes (Milestone 6, migration `0007_battles`).** `armies` gains `battle_id`, `engageable_from` (the end of a truce), `pursuit_target_army_id`, `join_battle_id` with `join_side`, and `victory_battle_id` (allies who won together).

**Implementation notes (Milestone 7, migration `0010_sieges`).** `armies` gains `target_building_id` with `target_order` (`station` or `attack`, 12.6), and `next_strike_at` while it attacks.

**Implementation (Milestone 8).** `armies` has `stance`, `wounds` and `wounded_at` (14.3), `bombard` and `next_bombard_at` (14.10) and `safe_conduct_player_id` (10.5). Supplies are balances of the army's asset account.

**Logistics overhaul (migration `0025_convoys`).** `armies` has `target_convoy_id` and `raiding` (8.10).

## 18.6 Battle tables

### battles

```text
id
world_id
location_x
location_y
status
created_at_game_time
completed_at_game_time
next_resolution_game_time
winner_side_id
```

### battle_sides

```text
id
battle_id
side_number
```

### battle_participants

```text
id
battle_id
side_id
army_id
joined_at_game_time
status
retreat_ordered_at_game_time
```

### battle_rounds

```text
id
battle_id
round_number
resolution_game_time
summary
```

### battle_events

```text
id
battle_id
event_type
event_data
created_at_game_time
```

Battle event data should be structured and suitable for future client-side visualisation.

**Implementation notes (Milestone 6, migration `0007_battles`).**

- `battles` has `round` (rounds fought) and `winner` (1, 2, or null for nobody).
- `battle_sides` is not needed: a side is the number 1 or 2.
- `battle_events` is not needed: when armies joined and left is on `battle_participants`, and the rest is in `battle_rounds`.
- `battle_participants` has one row per army and battle, also if the army left and came back: side, status (`fighting`, `retreating`, `retreated`, `destroyed`, `survived`), times, the units it brought in, losses and wounds.
- `battle_rounds` stores the losses of each army and the units left on each side.
- Units and losses here are history. The ledger remains the truth about what an army has.
- `pnpm ledger:verify` also checks that armies and battles agree about who is fighting.
- Migration `0008_battle_names_and_seeds` adds `name` and `seed` (14.1). Earlier battles are named after their place.
- Migration `0009_honored_graves` (Milestone 7) adds `honored_graves`: player, battle and time (17.12).

**Implementation (Milestone 8).** `battle_participants` has `dug_in`; `battle_rounds` has `conditions`, what surrounded each army in that round (14.11).

## 18.7 Research and manufacturing tables

### research_definitions

```text
id
name
requirements
effects
duration
```

### player_research

```text
id
player_id
research_id
progress
status
started_at_game_time
completed_at_game_time
```

### production_recipes

```text
id
name
inputs
outputs
duration
requirements
```

### production_jobs

```text
id
factory_building_id
recipe_id
status
started_at_game_time
completes_at_game_time
```

### Implementation notes (Milestone 4, migration `0004_research_and_jobs`)

- `research_definitions` and `production_recipes` are not tables: definitions live in code.
- `player_research` has no `progress` column, because progress is calculated (11.1). A project can be started only once per player, and only one can be in progress.
- `production_jobs` adds `quantity` and `outputs` (what the whole batch delivers). Only one job per building can be in progress.
- Both are `in_progress` or `completed`, with game-time timestamps.
- Milestone 7 (migration `0010_sieges`) adds `banked_progress` and `counted_from` to `player_research` (11.1), and the job status `lost` (16.7).

## 18.8 Trading tables

### trade_offers

```text
id
seller_player_id
status
created_at
expires_at
completed_at
```

### trade_offer_lines

```text
id
trade_offer_id
side
asset_definition_id
unique_asset_instance_id
quantity
```

Suggested side values:

```text
OFFER
REQUEST
```

**Implementation (Milestone 8).** `packages/db/src/schema/trade.ts`. `trade_offers` also holds the world, the recipient, the escrow account (there is no `trade_escrow` table), the garrison that receives units asked for, and why it was closed. A line holds its asset and quantity, the unique instance for a building or trophy, and the building concerned: the one traded, or the one that offered units came from and go back to.

**Trade orders (migration `0039_trade_orders`).** `trade_orders` holds the standing orders (10.7): owner, building, `side`, asset, quantity, `price`, `repeat_hours`, `next_post_at` and `problem`. It is part of the world in memory (4.4). `trade_offers.post_order_id` is the order that put an offer up; it has no foreign key, since offers outlive orders.

**Logistics overhaul (migration `0026_trading_posts`).** The recipient can be null, which makes an open listing. `goods_from_building_id` and `goods_to_building_id` are the seller's stores; null means the main inventory.

## 18.9 Timers

The table `scheduled_events` is gone since transition plan stage 4c (migration `0034_timers_from_the_world`). Timers are read from the world (19.2). Three columns hold what the world does not tell by itself:

| Column | Clock | Meaning |
|---|---|---|
| `worlds.next_collection_at` | Game | The next hourly collection (8.3) |
| `worlds.next_tariff_at` | Real | The next tariff of the server (9.8) |
| `player_absences.final_collection_done` | | Whether the last collection of a player who is away has taken place (8.3) |

The migration copied the pending times of the world from the table before dropping it.

## 18.10 Administrative tables

### admin_adjustments

```text
id
admin_user_id
target_player_id
transaction_id
adjustment_type
reason
created_at
```

All manual changes should create an auditable record.

### world_setting_changes

`world_id`, `key`, `value`, `changed_by`, `reason`, `created_at` (migration `0030_world_settings`). One row for every change an admin makes to a world setting (22.5). It is only added to, so it is the audit record too: the latest row of a key counts.

## 18.11 Convoys and the market (2026-12-31)

`convoys` (migration `0025_convoys`) holds one row per convoy: world, owner, `kind` (`transfer`, `trade`, `plunder`), `status` (`travelling`, `arrived`, `plundered`), its asset account, start, destination and times, the building it goes to, `raidable_from`, and the player who leaves it alone. Rows are kept after arrival as a record.

**Stage 6 (2027-01-02, migration `0036_storage_and_logistics`).** `convoy_schedules` holds the schedules (8.15): owner, both stores, `goods` (amount and minimum for each item), interval, `paused`, `next_departure_at`, `last_outcome` and the army that escorts. It is part of the world in memory (4.4). `convoys.schedule_id` says which schedule a convoy belongs to. `armies.escort_convoy_id` is the convoy an army goes along with. `buildings` adds `deliver_to_id`, `draw_from_id` and `item_limits`.

The stock of the market is the balances of one account of type `MARKET` per world. Its prices are in 18.14.

`pnpm ledger:verify` also checks that travelling convoys carry something and others are empty.

## 18.12 Wonders (2026-12-31)

Migration `0027_wonders` adds `supplied_from` and `supplied_until` to `buildings` (7.6) and `tolled_by` to `convoys` (8.11). Auras, limits, recovery and sight need no columns: they are worked out from the definitions and from where things are.

## 18.13 Bank accounts (2027-01-01)

`bank_accounts` (migration `0031_bank_accounts`) has a row for every account: its ledger account (type `BANK`, which holds the balance), world, holder, the bank it is in (null for a player's own account), and when it was last chosen to pay. The latest choice pays, unless payment is automatic (18.15). `closed_at` is set when the bank is destroyed or sold; the row stays, because the journal refers to it. Two partial unique indexes allow one own account per player, and one open account per bank and holder.

`trade_offers.money_account_id` is the seller's account that the coins of an offer came from, or go to.

The migration also moved the coins that lay in stores, buildings and convoys into accounts, through the ledger: first into the own account up to its limit, then into the banks, and what was left into the own account above its limit.

`pnpm ledger:verify` also checks that coins are only in accounts and escrow, that accounts hold nothing else, and that closed accounts are empty.

## 18.14 Market prices (2027-01-01)

Migration `0032_market_prices`. Both tables are in real time.

- `market_prices` has a row per world and commodity: `drift` and `target` (logarithms of the price compared to the base price), `trend`, `pressure` (goods), `spread` (null for that of the definition) and `stepped_at`. A commodity without a row is at its base price.
- `market_price_history` is what the market paid at each step. Every step is kept for two days and then one an hour for 31 days, which is what the charts show (19.3).

Prices are not assets, so they are not in the ledger. Changes by an admin are recorded in `world_setting_changes` with the key `market:<commodity>`.

## 18.15 Paying choices (2027-01-01)

`paying_choices` (migration `0033_paying_choices`) has at most one row per world and player: `any_account` (coins come from every account, 9.8) and `goods_account_id`, the ledger account of the store that orders take their goods from (8.8), null for every store. A player without a row pays from the chosen account and from every store.

## 18.16 Reading many rows (2027-01-01)

**Since stage 4b** commands read the world from memory (4.4), and this matters only for writing and for history. Measured on a copy of the development world with 830 buildings (2027-01-01):

| | Before 4b | After 4b |
|---|---|---|
| A command that does nothing | 41 ms, 28 queries | 6 ms, 3 queries |
| Finishing a manufacturing job | 65 ms | 11 ms |
| Hourly collection for everyone | 1.3 s, 986 queries | 0.7 s, 420 queries |
| Collect all, 343 buildings with goods | 355 ms, 343 queries | 285 ms, 194 queries |
| Collect all, nothing to collect | 55 ms | 7 ms |
| A player's buildings | 14 ms | 6 ms |
| Six game hours of events | 25.9 s | 8.5 s |

**Since stage 4c** a collection saves all its buildings in one statement. On a copy of a busier moment of the same world, collect all with goods waiting went from 422 ms and 301 queries to 149 ms and 9, and twelve game hours of timers from 15.5 s to 12.2 s.

**Since stage 5a** the world changes in memory and each turn saves once (4.4). On the same copy, collect all went from 154 to 204 ms with 9 queries to 54 to 62 ms, an hour of timers from 966 to 476 ms, and twelve hours from 11.8 to 5.7 s. Statements are kept below 16 KB: the time that the database takes to receive a larger one rises steeply, so 366 buildings take 49 ms in one statement and 8 ms in three.

**Since stage 5c** routine turns do not touch the database (4.4). Twelve game hours of timers take 1.1 s with no query, where they took 4.1 s and 3,772, and 11.8 s before stage 5. Saving an hour of them takes about 50 ms.

**Since stage 4d** a change is only sent to those who can see it (21.1). Measured on a generated world of 400 x 400 tiles with 16 players, each looking at 9 chunks:

| | 2,500 buildings, 250 armies | 5,000 buildings, 500 armies |
|---|---|---|
| A changed building, sent to all 16 together | 0.6 KB | 0.7 KB |
| A changed army, sent to all 16 together | 1.2 KB | 1.2 KB |
| Opening the map: what a player gets, before compression | 62 KB | 125 KB |
| The same if it were the whole world | 1,036 KB | 2,071 KB |
| From far away: all settlements | 229 KB | 401 KB |
| Server time to tell all 16 of a building | 0.9 ms | 1.8 ms |
| Server time to tell all 16 of an army | 1.4 ms | 3.0 ms |

So what is sent for a change does not depend on the size of the world. Opening the map doubled because the same land had twice as many buildings. The server's time does grow, because it goes through all armies for each change; an index of armies by chunk would end that.

**Since stage 5b** goods are not in the journal (9.5). The database of the development world shrank from 426 to 35 MB, collect all went from 54 to 14 ms, and an hour of timers from 476 to 333 ms.

**After stage 5** (2027-01-01), on a copy of the development world with 841 buildings, one player of which owns 366:

| | Before stage 5 | After |
|---|---|---|
| Collect all | 154 to 204 ms | 16 to 24 ms, of which 11 to 19 wait for the database |
| A game hour of timers | 966 ms | 90 ms, no queries |
| Saving what happened in it | part of the above | 40 ms, 15 queries, in one turn |
| Twelve game hours | 11.8 s, 7,006 queries | 1.0 s, no queries |

And on a generated world of 400 x 400 tiles with 5,000 buildings, 500 armies, 16 players and 64 factories that never stop:

| | After stage 5 | With the shortcuts below |
|---|---|---|
| A game hour of timers | 65 to 72 s | 14 to 15 s |
| Collect all | not measured | 41 to 61 ms |
| Loading the world at the start | 0.2 to 0.4 s | the same |

At speed 60 a game hour is one real minute, so without the shortcuts that world would have fallen behind its own clock. Every batch of a factory runs the military simulation up to its moment, and that looked at each army with each building, and at each army with each other army. Now:

- **An army that lacks nothing its owner has does not look for a place to load** (14.9). For the others, the garrisons and capitals of each player are picked out once per run.
- **Two armies whose ways stay in rectangles far apart are not compared further** (`comeNear`, 13.2).

Neither changes what happens: 4 x 48 game hours played with `tools/replay-world.ts` gave the same files. What is left is about 19 ms per batch, half of it for building the simulation's view of all buildings anew ([register](../backlog.md), T28).

Ask for what belongs to a world with a join, not with a list of hundreds of ids. A request of more than 16 KB, which is about 400 ids, takes 44 ms to reach PostgreSQL in Docker on the development machine, although it is answered in less than 1 ms. The cause is probably the network of Docker; it was not tested elsewhere. Every command sent four such requests. Without them a command that did nothing took 43 ms instead of 225, with 816 buildings.

# 19. Background processing and timers

## 19.1 General approach

Do not implement a continuously executing game loop.

Instead, a task of the server asks every two seconds of real time (`EVENT_POLL_INTERVAL_MS`) what is due, and makes it happen. Only the server of the world does so, one thing at a time in the queue (4.3), so nothing needs locks.

## 19.2 Timers (transition plan stage 4c, 2027-01-01)

**Nothing is scheduled.** What is due next is worked out from the world in memory whenever it is needed (`findDueTimer` in `scheduler/timers.ts`). A building under construction knows when it will be finished, and an army when it arrives. Before, a table repeated this, and each change of a plan had to change its event too. Now there is one truth and nothing to forget. Looking takes about 0.02 ms with 840 buildings.

**One fixed order:** by game time, and at the same moment by kind, then by id.

| Order | Timer | Read from |
|---|---|---|
| 1 | `ARMY_ARRIVAL` | Armies on their way. All that arrive at one moment are one timer |
| 2 | `WORLD_SIMULATION` | The next moment of armies, battles, convoys and repairs (13.2) |
| 3 | `BUILDING_CONSTRUCTION_COMPLETE` | Buildings under construction |
| 4 | `MANUFACTURING_COMPLETE` | Jobs, except in damaged buildings, where they wait |
| 5 | `RESEARCH_COMPLETE` | Research in progress |
| 6 | `TRADE_EXPIRY` (real time) | Open offers |
| 7 | `TRADE_ORDER` (real time) | `next_post_at` of trade orders (10.7) |
| 8 | `OFFLINE_COLLECTION` (real time) | Players who are away (8.3) |
| 9 | `AUTO_COLLECTION` | `worlds.next_collection_at` |
| 10 | `CONVOY_SCHEDULE` | Schedules that are not paused (8.15) |
| 11 | `SERVER_TARIFF` (real time) | `worlds.next_tariff_at` |

- **A real-time timer** is placed by the game time of its moment (5.6).
- **One turn per timer** changes the very thing that the timer was read from. After a crash it has therefore either happened or is still due. Routine ones are saved a little later (4.4).
- **The due time is the "now" of the timer.** A building due at 14:00 is completed at 14:00, even if the server was off all night. Results never depend on how late the server is.
- **Everything overdue happens before the next command,** whatever its kind. A command never acts on a world that is behind. Before, only military events and some jobs were sure to come first.
- **Repeating timers** move on to the next occurrence in the same turn. After a downtime every missed occurrence takes place, in order.
- **Failures** are logged and tried again after 5 seconds, then after longer and longer, while the others go on. After 5 attempts the timer is set aside until the server starts again. A repeating timer then moves on to its next occurrence. A timer that is still due after it was handled counts as failed, because it would otherwise be due for ever. None of this is stored (`scheduler/desk.ts`).
- **A new kind of timer** needs its place in this order, a line in `timers.ts` that reads it, and a handler in `handlers.ts`.

## 19.3 Periodic processing

Some processes do not require timers of the world.

For example:

- Automatic building resource collection.
- Proximity detection.
- Maintenance tasks.

These can be executed periodically by the worker.

**Implementation (Milestone 1; inside the server since 2027-01-01, 4.3).** The worker is a `PeriodicTaskRunner` that `apps/server/src/bootstrap/server.ts` starts once the server listens:

- Each task has a name, an interval and an optional run-on-start flag.
- A task never overlaps with itself: if a run is still in progress, the next tick is skipped.
- A failed run is logged and does not stop the worker.
- On SIGINT/SIGTERM the worker stops scheduling and waits for in-flight runs to finish.

Tasks so far: `save-world` (every 5 seconds, 4.4), `advance-market` (below), `purge-expired-sessions` (hourly), `purge-finished-work` (hourly) and `process-timers` (19.2). Automatic collection is a repeating timer rather than a periodic task, so it follows game time. Task intervals are wall-clock infrastructure timing; any game rule a task runs must still pick its clock (5.6).

**Purge (2027-01-01).** `purge-finished-work` deletes finished or lost production jobs after three real days, in batches (`workers/purge.ts`). Nothing reads them again. A job has no real time of finishing, so its age counts from when it was started. It also deletes what players could read about their goods after 30 days (9.5); the journal is not purged. The task also thins out the price history of the market (18.14).

**Market (2027-01-01).** `advance-market` looks every five seconds whether a price step is due (10.6). It is not a timer of the world, because one run can catch up on any number of steps. While the world is catching up (19.4) it waits. It takes a turn in the world only when there is something to do.

## 19.4 Recovery

Nothing is lost when the server stops, because everything that is due can be read from the world again. On restart it happens in the order of 19.2. That includes routine work of the last seconds that was not saved (4.4).

**Catching up (stage 4c; owner's decision).** After a long downtime there is much to do, and players wait until it is done:

- If it takes more than a second, all players see a screen with the progress instead of the game (`world.catchup.changed`, 21). The client ignores other world events meanwhile, and loads everything again at the end.
- A command that would have to wait for more than a second is refused with `WORLD_CATCHING_UP` (503). What has happened by then stays. Pages can still be read.
- **How long:** about 0.1 seconds per game hour with 840 buildings (1 second before stage 5), so at speed 60 about 6 seconds for each hour of downtime. A server that is killed meanwhile goes on where it was.

# 20. API specification

Use REST endpoints for player commands and data retrieval.

Use Socket.IO for notifications and world updates.

The API should accept commands rather than arbitrary database mutations.

**Conventions (implemented).**

- Request bodies are validated with Zod schemas from `@vanguard/shared`. The client imports the same schemas, so a form shows the same rules the server enforces.
- Every error response uses one shape: `{ "error": { "code", "message", "fields?" } }`. `code` is a stable machine-readable string (e.g. `VALIDATION_FAILED`, `USERNAME_TAKEN`, `INVALID_CREDENTIALS`). `fields` maps field names to messages for validation errors.
- An expected failure is thrown as an `AppError(status, code, message)`. Anything else becomes a generic 500, with details logged on the server but never sent to the client.
- `GET /api/health` reports API and database reachability, for deployment health checks.

## 20.1 Authentication

```text
POST /api/auth/register
POST /api/auth/login
POST /api/auth/logout
GET  /api/auth/me
```

Use secure password hashing and server-managed sessions.

**Implementation (Milestone 1).**

*Registration* takes a username and password only:
- Username: 3–24 characters, letters, digits and underscores, unique ignoring case.
- Password: 6–128 characters.
- A successful registration logs the player in immediately (201 plus session cookie).

*Login* matches the username ignoring case. An unknown username and a wrong password give the same 401 `INVALID_CREDENTIALS` response, so usernames cannot be probed. A suspended account gets 403 `ACCOUNT_SUSPENDED`.

*Sessions*:
- The server issues a 256-bit random token in the `vanguard_session` cookie: `httpOnly`, `SameSite=Lax`, `Secure` when `COOKIE_SECURE=true`.
- Only the token's SHA-256 digest is stored (`sessions` table, section 18.1), so a leaked database cannot be replayed as live sessions.
- Sessions last 30 days. The expiry slides forward with use, but the database is updated at most once an hour per session.
- Logout deletes only that session and immediately disconnects its sockets.
- The worker purges expired sessions.
- Each request resolves the cookie once, in an `onRequest` hook. Handlers call `requireAuth(request)` or `requireAdmin(request)`.

*Password storage — development decision.* At the project owner's request, passwords are currently stored **unhashed**, so test accounts are easy to inspect. To make the switch painless later:
- Stored values are self-describing: `plain$<password>` or `scrypt$<salt>$<hash>`.
- `PASSWORD_SCHEME` (`plain` | `scrypt`) controls how *new* passwords are stored. Verification reads the scheme from the stored value, so existing accounts keep working after a switch, with no migration.
- `scrypt` uses Node's built-in crypto (no native dependencies) and is already implemented and tested.
- The API logs a warning at start-up while `PASSWORD_SCHEME=plain`.
- **Before any public alpha, set `PASSWORD_SCHEME=scrypt` and reset or rehash existing passwords.**

*Admin accounts*: `pnpm db:seed` creates the first admin (`SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD`). It goes through the normal registration service and is safe to run repeatedly.

*Preferences (Milestone 7)*: `GET /api/preferences` and `PUT /api/preferences` with `{ pinnedResources }` (at most 3) read and save choices that follow a player to every device. They are stored in `player_settings.preferences`.

## 20.2 World

```text
GET /api/world
GET /api/world/tiles
GET /api/world/tiles/:x/:y
GET /api/world/claims
```

World requests should support bounding-box queries so the client can request only the currently visible map area.

**Implementation (Milestone 2).** All world routes require a logged-in player.

| Route | Response |
|---|---|
| `GET /api/world` | `{ id, key, name, width, height, clock }`, where `clock` is the game clock state (5.4). |
| `GET /api/world/timeline` | `{ points: [{ realTime, gameTime }], speedMultiplier }`, to find the real date of an event (5.5). |
| `GET /api/world/tiles?x&y&width&height` | A compact snapshot of a rectangle (default: the whole world). The box is clamped to the world; a box starting outside the world is a 400 `BOUNDS_OUTSIDE_WORLD`; at most 128×128 tiles per request. |
| `GET /api/world/overview` | The world in low resolution (6.7): `step`, size, the terrain ids, and one character per sample. |
| `GET /api/world/chunks?at=3.4,3.5` | Up to 16 chunks (6.7), each encoded like a rectangle of tiles. |
| `GET /api/world/tiles/:x/:y` | `{ x, y, terrainId, deposits[], building }`. A tile outside the world is a 404 `TILE_NOT_FOUND`. |
| `GET /api/world/claims` | What placing a building depends on beyond the area on screen and the borders: `standing`, how many there are of each type that is limited per world (7.7). Borders come with `area.changed` (21.1). |
| `GET /api/world/buildings?x&y&width&height&owner` | All standing buildings in the rectangle (default: the whole world), or of one owner, with public information only: type, owner, position, status and construction times. |

The snapshot is encoded compactly: `terrainPalette` (the distinct terrain ids), `terrain` (one palette index per tile, row-major within `bounds`), and `deposits` (`{x, y, resourceId, abundanceGradeId}`, sorted). The client loads chunks instead since 2027-01-01; rectangles of at most 128×128 are still served.

If no world has been imported, world routes return 503 `WORLD_NOT_AVAILABLE` with instructions.

## 20.3 Buildings

```text
GET  /api/buildings
GET  /api/buildings/:id
POST /api/buildings
POST /api/buildings/:id/collect
POST /api/buildings/:id/destroy
POST /api/buildings/:id/recruit
GET  /api/buildings/:id/inventory
```

The destroy operation is initially available only for valid capital siege outcomes and administrative actions.

**Implementation (Milestone 3).** `GET /api/buildings` lists only the player's own buildings. `GET /api/buildings/:id` on another player's building returns `{ owned: false, building }` with the public fields only. Its inventory and collect routes answer 404.

| Route | Purpose |
|---|---|
| `GET /api/buildings` | Own buildings with production and contents, plus `freeConstructions` (types the player can still build free). |
| `GET /api/buildings/:id`, `/:id/inventory` | One building; its contents right now. |
| `POST /api/buildings` | `{ buildingType, x, y, deposit? }` → 201 with the building and new balances. |
| `POST /api/buildings/:id/collect` | Collects everything, or only `{ assets }`. |
| `POST /api/buildings/collect-all` | Delivers to the stores of all buildings, and brings the goods of those without one to the main inventory (8.4). Returns `collected`, `delivered`, `leftBehind`, `undelivered` and `balances`. |

A refused command returns 409 with the reason: `TERRAIN_NOT_ALLOWED`, `DEPOSIT_REQUIRED`, `DEPOSIT_NOT_AVAILABLE`, `DEPOSIT_IN_USE`, `TILE_OCCUPIED`, `FOREIGN_LAND`, `INSUFFICIENT_ASSETS` or `BUILDING_NOT_READY`. The destroy route arrives with its milestone.

**Added 2027-01-02.** `POST /api/buildings/:id/cancel` and `/:id/dismantle` (7.8) answer with the `goods` and `coins` returned and the new balances. Refusals: `ALREADY_BUILT`, `BUILDING_NOT_READY`, `UNDER_SIEGE`, `UNITS_INSIDE`, `NOT_EMPTY`, `NO_ROOM` (409). `POST /api/buildings` and `POST /api/research/start` take `buy: { maxCoins }` (8.8); `CAN_BUY_MATERIALS` carries the offer in the `details` of the error.

**Implementation (Milestone 4).** An own building now also lists its `contents` and current `job`. There is no recruit route, because recruiting is a job.

| Route | Purpose |
|---|---|
| `POST /api/buildings/:id/jobs` | `{ recipeId, quantity }`: pays for a batch and starts it. |
| `POST /api/buildings/:id/transfer-units` | `{ toBuildingId, units }`: moves finished units to a garrison in range. |

- Job refusals: `RECIPE_NOT_AVAILABLE`, `BUILDING_BUSY`, `RESEARCH_REQUIRED`, `BUILDING_NOT_READY`, `INSUFFICIENT_ASSETS` (409); `UNKNOWN_RECIPE`, `QUANTITY_TOO_LARGE` (400).
- Transfer refusals: `UNITS_GARRISONED`, `NOT_A_GARRISON`, `OUT_OF_RANGE`, `BUILDING_NOT_READY`, `INSUFFICIENT_ASSETS` (409); `UNKNOWN_UNIT` (400).
- Asking to collect units is refused with `UNITS_NOT_COLLECTABLE`.

**Implementation (Milestone 6).** `POST /api/buildings/:id/name` with `{ name }` names a capital (7.2). Other buildings are refused with `NOT_A_CAPITAL`.

**Implementation (Milestone 7).** Everyone sees a building's `health` and `damagedAt`. The owner also sees `defensive`. There is no `destroy` route, because only sieges destroy buildings.

| Route | Purpose |
|---|---|
| `POST /api/buildings/:id/repair` | Pays for and orders a complete repair (16.5). Refusals: `NOT_DAMAGED`, `REPAIR_ORDERED`, `UNDER_SIEGE`, `INSUFFICIENT_ASSETS` |
| `POST /api/buildings/:id/defensive` | `{ defensive }`: the defensive setting (16.4). Refusal: `NO_DEFENSIVE_SETTING` |

Starting a job in a damaged building is refused with `BUILDING_DAMAGED`.

**Added 2026-12-31.** `POST /api/buildings/:id/recipe` with `{ recipeId }`, or `null` to stop, sets what a continuous building makes (11.2). It is refused with `WORKS_IN_BATCHES` for other buildings, and the jobs route is refused with `WORKS_CONTINUOUSLY` for continuous ones. Everyone sees `repairStartedAt` and `repairCompletesAt`.

**Logistics overhaul.** The owner also sees `autoCollect`, `autoSupply` and `freeSpace`. The name route takes warehouses too, and the recipe route factories.

| Route | Purpose |
|---|---|
| `POST /api/buildings/:id/crop` | `{ cropId }`: what a farm grows (8.7) |
| `POST /api/buildings/:id/logistics` | `{ autoCollect?, autoSupply?, itemLimits? }`: the switches and limits of a warehouse (8.9). The limits replace the ones before. Refusals: `NOT_A_WAREHOUSE`, `NOT_AUTOMATIC` for turning on what this type does not do, `LOOT_ONLY` for limits of a keep |
| `POST /api/buildings/:id/links` | `{ deliverToId?, drawFromId? }`: the stores it uses (8.14). `null` removes one, and what is left out stays. Refusals: `NOTHING_TO_LINK`, `STORE_NOT_FOUND`, `BUILDING_NOT_READY`, `NOT_A_WAREHOUSE`, `LOOT_ONLY`, `TO_BE_DESTROYED`, `STORE_TOO_FAR` |
| `POST /api/buildings/:id/stock` | `{ direction: 'in' or 'out', goods, trophyIds }`: moves goods between a warehouse and the main inventory. Refusals: `NO_CAPITAL_NEARBY`, `ITEM_LIMIT_REACHED`, `GOODS_ONLY`, `WAREHOUSE_FULL`, `INVENTORY_FULL`, `LOOT_ONLY`, `INSUFFICIENT_ASSETS` |

## 20.4 Assets

```text
GET /api/assets
GET /api/assets/accounts/:id
GET /api/assets/transactions
GET /api/assets/totals
```

Players should only be able to inspect accounts they own or are authorised to view.

**Implementation (Milestone 3).** `GET /api/assets` returns balances and unique assets with their `properties` (9.1). `GET /api/assets/transactions?cursor&limit` returns history newest first, a page at a time, showing only the changes to the player's own account. Since 2027-01-01 the history covers all of their money accounts as well (9.8), and leaves out what only moved between them. Since stage 5b it has no routine (9.5), and `GET /api/assets/totals` returns what was gained and lost on each of the last 30 days.

`GET /api/assets` also says which store orders are paid from, as `goodsFrom`: `automatic`, `main` or the id of a warehouse. `PUT /api/stores/paying` with `{ goodsFrom }` changes it (8.8). Refusal: `STORE_NOT_FOUND`.

## 20.5 Trading

```text
GET    /api/trades
POST   /api/trades
GET    /api/trades/:id
POST   /api/trades/:id/accept
POST   /api/trades/:id/cancel
```

**Implementation (Milestone 8).** `apps/server/src/trade/routes.ts`; bodies are in `apps/shared/src/schemas/trades.ts`.

| Endpoint | Purpose |
|---|---|
| `GET /api/players` | The other players, and whether each can trade (`canTrade`) |
| `GET /api/trades` | Own open offers, sent and received, open listings of everyone, and the last 30 closed |
| `POST /api/trades` | Make an offer; without `toPlayerId` it is open to all. `goodsFrom` and `goodsTo` are own stores (main inventory if left out) |
| `POST /api/trades/:id/accept` | Accept, saying where units and goods come from and go to |
| `POST /api/trades/:id/decline` | Turn down (recipient) |
| `POST /api/trades/:id/cancel` | Withdraw (seller) |
| `GET /api/trade-orders` | Own trade orders (10.7), with whether each is on offer and why not |
| `POST /api/trade-orders` | `{ buildingId, side, assetId, quantity, price, repeatHours? }` → 201. Refusals: `BUILDING_NOT_FOUND`, `NO_TRADE_ORDERS`, `TOO_MANY_ORDERS`, `ORDER_TOO_LARGE`, `UNKNOWN_ASSET`, `ORDER_NOT_POSTED` |
| `DELETE /api/trade-orders/:id` | Removes it and its offer (`ORDER_NOT_FOUND`) |

## 20.6 Military

```text
GET  /api/armies
GET  /api/armies/:id
POST /api/armies
POST /api/armies/:id/move
POST /api/armies/:id/cancel-movement
POST /api/armies/:id/reinforce
POST /api/armies/:id/retreat
POST /api/armies/:id/pursue
```

**Implementation (Milestone 5).** `apps/server/src/armies/routes.ts`.

| Endpoint | Body | Purpose |
|---|---|---|
| `GET /api/armies` | – | The player's own armies. Those of others come by area (21.1), with `units` null |
| `POST /api/armies` | `{ from, units }` | New army from a garrison, or split off another army |
| `POST /api/armies/transfer` | `{ from, to, units }` | Reinforce, merge or station |
| `POST /api/armies/:id/move` | `{ x, y }` | Move or redirect |
| `POST /api/armies/:id/stop` | – | Stand still here |
| `POST /api/armies/:id/name` | `{ name }` | Rename; empty for a new random name (since 2026-12-31) |

`from` and `to` are `{ type: "building" \| "army", id }`. `transfer` replaces the suggested `reinforce`, and `stop` replaces `cancel-movement`. Error codes include `ARMY_MOVING`, `OUT_OF_RANGE`, `NOT_A_GARRISON`, `ARMY_LIMIT_REACHED`, `ARMY_WOULD_BE_EMPTY`, `OUTSIDE_WORLD` and `ALREADY_THERE`.

**Implementation (Milestone 6).** `POST /api/armies/:id/pursue` with `{ targetArmyId }`. There is no `retreat` route: `move` in a battle is a retreat, and `stop` ends it. Armies now carry `battleId` and `engageableFrom`; `pursuingArmyId` and `joiningBattleId` are shown to the owner only. New error codes: `ARMY_IN_BATTLE`, `INSIDE_BATTLE`, `TARGET_NOT_FOUND` and `OWN_ARMY`.

**Implementation (Milestone 7).** Two orders at a building (12.6):

| Endpoint | Body | Purpose |
|---|---|---|
| `POST /api/armies/:id/station` | `{ buildingId }` | Go inside an own garrison. `army` in the answer is null if it is inside already |
| `POST /api/armies/:id/attack` | `{ buildingId }` | Attack another player's building |

Armies now carry `attackingBuildingId` once an attack has begun, for everyone, and `target` for the owner only. New error codes: `OWN_BUILDING` and `ARMY_TOO_WEAK`.

**Implementation (Milestone 8).**

| Endpoint | Body | Purpose |
|---|---|---|
| `POST /api/armies/:id/stance` | `{ stance }` | `standard`, `assault` or `hold` (14.12) |
| `POST /api/armies/:id/bombard` | `{ target }` | A building, an army, or a side of a battle (14.10) |

New error codes: `NO_ARTILLERY`, `OWN_BUILDING`, `OWN_ARMY`, `ALLIED_ARMY` and `OTHER_SIDE`.

## 20.7 Battles

```text
GET  /api/battles
GET  /api/battles/:id
POST /api/battles/:id/join
POST /api/battles/:id/retreat
GET  /api/battles/:id/history
```

**Implementation (Milestone 6).** `apps/server/src/battles/routes.ts`.

| Endpoint | Body | Purpose |
|---|---|---|
| `GET /api/battles` | – | Battles in progress, then finished ones, newest first: the latest 50 of anyone (their graves are on the map) and the player's own last 20. With `?ids=a,b`, up to 50 given ones instead |
| `GET /api/battles/:id` | – | One battle with its rounds |
| `POST /api/battles/:id/join` | `{ armyId, side }` | Go there and fight on that side |

Everyone sees the players, sizes and rounds of a battle. Unit compositions and losses by type are null unless the player took part. Error codes: `BATTLE_NOT_FOUND`, `OTHER_SIDE` and `ARMY_IN_BATTLE`.

**Implementation (Milestone 7).** `POST /api/battles/:id/honor` clears the grave of a battle from the player's own map (17.12). Battles carry `honored`.

## 20.8 Research

```text
GET  /api/research
POST /api/research/start
GET  /api/research/progress
```

**Implementation (Milestone 4).** `GET /api/research` returns completed research, the current project with its completion time, and the player's universities. The client works out progress from these, so there is no progress route. `POST /api/research/start` takes `{ researchId }`, and queues it if a project is in progress; the response of `GET` lists the `queue` with the times each would end. Refusals: `RESEARCH_IN_PROGRESS` (ordered already), `RESEARCH_QUEUE_FULL`, `RESEARCH_COMPLETED`, `PREREQUISITE_MISSING`, `NO_UNIVERSITY`, `INSUFFICIENT_ASSETS` (409); `UNKNOWN_RESEARCH` (400).

## 20.9 Administration

Administrative routes should be separate from ordinary player routes.

```text
GET  /api/admin/players
GET  /api/admin/players/:id
POST /api/admin/players/:id/assets
POST /api/admin/players/:id/adjustments
POST /api/admin/buildings
POST /api/admin/armies
POST /api/admin/battles
POST /api/admin/world/modify
POST /api/admin/game-clock
POST /api/admin/configuration
```

Every administrative write operation must record the administrator and reason.

**Implementation (Milestone 3).** Only what is needed to test the economy; the rest is in the [long-term register](../backlog.md).

- `GET` / `PUT /api/admin/clock`: read or change speed and pause.
- `POST /api/admin/assets/adjust`: add or remove a player's resources and manufactured goods (not units), with a mandatory reason. It is recorded as an `ADMIN_ADJUSTMENT` transaction naming the administrator.

Clock changes are written to the server log with the administrator's id, but not yet to an audit table.

- `GET` / `PUT /api/admin/settings` (2027-01-01): read or change the world settings (22.5). A change names the settings and gives a reason.
- `GET /api/admin/economy` (2027-01-01): the money of the world (22.6).
- `POST /api/admin/world/verify` (2027-01-01): compares the world in memory with the database (4.4). Returns `{ differences }`, empty if all is well.

## 20.10 Convoys (2026-12-31)

| Endpoint | Purpose |
|---|---|
| `GET /api/convoys` | The player's own convoys on their way, their `schedules`, and the `limit` (8.10). Those of others come by area (21.1), with `kind`, `toBuildingId`, `goods` and `trophies` null |
| `GET /api/convoys/route?fromBuildingId&toBuildingId` | How a convoy would go between two own buildings: `points`, `distance`, and `reaches` (12.8) |
| `POST /api/convoys` | `{ fromBuildingId, toBuildingId, goods, trophyIds, escortArmyId? }` → 201. A capital stands for the main inventory |
| `POST /api/convoys/schedules` | `{ fromBuildingId, toBuildingId, goods: { id: { amount, keep } }, intervalMinutes, paused, escortArmyId }` → 201 (8.15) |
| `PUT /api/convoys/schedules/:id` | The same body: changes a schedule |
| `DELETE /api/convoys/schedules/:id` | Ends it |
| `POST /api/armies/:id/escort` | `{ convoyId }`: sends an army to an own convoy |
| `POST /api/armies/:id/raid` | `{ convoyId }`: sends an army after a convoy |
| `POST /api/armies/:id/raiding` | `{ raiding }`: raid whatever comes close |

Refusals: `NOT_A_STORE`, `SAME_STORE`, `WAREHOUSE_FULL`, `INVENTORY_FULL`, `LOOT_ONLY`, `CONVOY_LIMIT_REACHED`, `INSUFFICIENT_ASSETS`; for raids `CONVOY_NOT_FOUND`, `OWN_CONVOY` and `TRADE_CONVOY`; for escorts `ESCORT_NOT_READY`; for schedules `NOT_FOR_SCHEDULES`, `INVALID_INTERVAL`, `ESCORT_TAKEN` and `SCHEDULE_NOT_FOUND`. `player.schedules.changed` tells the owner to ask again.

## 20.11 Market (2026-12-31)

| Endpoint | Purpose |
|---|---|
| `GET /api/market` | Every commodity with its stock, prices, spread, what the price is made of (`drift`, `pressure`), and the price a day ago |
| `GET /api/market/:assetId/history?range=` | What the market paid: `day` (every 5 minutes), `week` (hourly) or `month` (every 4 hours) |
| `POST /api/market/orders` | `{ side: 'sell' or 'buy', assetId, quantity, warehouseId?, limit? }` → the coins paid, the new listing and the main inventory |
| `GET /api/admin/market` | The same for admins, with the normal price, target and normal stock |
| `PUT /api/admin/market/:assetId` | `{ changes: { price?, target?, spread?, stock? }, reason }`; null for `target` or `spread` means the normal one. Refuses a spread within a price step (`SPREAD_TOO_SMALL`) |

Refusals: `NO_BANK`, `NOT_A_COMMODITY`, `MARKET_SOLD_OUT`, `WORTH_NOTHING`, `PRICE_CHANGED`, `WAREHOUSE_FULL`, `INVENTORY_FULL`, `LOOT_ONLY`, `INSUFFICIENT_ASSETS`, `ACCOUNT_FROZEN`, `ACCOUNTS_FULL`.

## 20.12 Intelligence (2026-12-31)

`GET /api/intelligence` returns what the player's own working radio towers hear at this moment (12.7): `armies` and `garrisons` (units by army or building id) and `convoys` (goods by convoy id). All are empty for a player without one.

Own buildings also list `boosts` (the auras that help them now) and `supplied` (7.6). `POST /api/buildings/:id/stock` also takes museums, with `TROPHIES_ONLY` for goods, and the name route takes them too. Building refuses with `LIMIT_REACHED` (7.7).

## 20.13 Bank (2027-01-01)

| Endpoint | Purpose |
|---|---|
| `GET /api/bank` | Own accounts with balance, limit, whether they are frozen and whether they pay; whether payment is `automatic`; the server tariff and when it is next due |
| `PUT /api/bank/paying` | `{ accountId }`: pay from this one from now on, or from any with `automatic` |
| `POST /api/bank/transfers` | `{ fromId, toId, amount }`, between own accounts |

All three answer with the accounts. Refusals: `ACCOUNT_NOT_FOUND`, `SAME_ACCOUNT`, `ACCOUNT_FROZEN`, `ACCOUNT_FULL`, `INSUFFICIENT_ASSETS`.

# 21. Real-time communication

Socket.IO will be used for events that players should receive without refreshing the application.

Suggested event names:

```text
world.building.created
world.building.updated
world.building.completed

army.created
army.moved
army.arrived
army.encountered
army.destroyed

battle.created
battle.updated
battle.reinforced
battle.round_resolved
battle.retreat_started
battle.completed

trade.created
trade.accepted
trade.cancelled

player.notification
```

Organise connections using server-controlled rooms:

```text
world:{world_id}
player:{player_id}
battle:{battle_id}
```

Players should only receive private inventory and account information belonging to them.

**Implementation (Milestone 1).**

- The Socket.IO server is attached to the Fastify HTTP server at `/socket.io`.
- **Authentication**: the handshake must carry the same `vanguard_session` cookie as the REST API, resolved through the same session service. Connections without a valid session are refused with `connect_error` message `UNAUTHENTICATED`. On that error the client stops reconnecting and re-checks its login state.
- **Rooms**: on connection the server puts the socket in `player:{player_id}` and in an internal `session:{session_id}` room. Logging out a session disconnects every socket in its session room. Clients cannot join rooms themselves.
- **Events so far**: `session.ready` (server → client, once per connection) carries the player, the game clock state (5.4) and whether the world is catching up (19.4).
- Event names and payload types live in `@vanguard/shared` (`ServerToClientEvents` / `ClientToServerEvents`), so both sides are type-checked against one definition.
- **Development topology**: the Vite dev server (port 5173) proxies `/api` and `/socket.io` to the API (port 3000). The browser sees a single origin, so cookies work without CORS. Production will do the same with a reverse proxy (section 25).

WebSockets should primarily communicate state changes and notifications, rather than continuously stream army positions.

Clients can animate movement locally using authoritative timestamps.

**Implementation (Milestone 3).**

- New events: `world.clock.changed`, `player.assets.changed` (new balances) and `player.notification`.
- Sockets now also join `world:{world_id}`. Balances go only to `player:{player_id}`.
- **Events wait for the commit** (since 2027-01-01). What a transaction publishes is kept in memory until it has committed and then goes straight to Socket.IO, so clients only hear about what has happened (`realtime/live.ts`). Publishing outside `transact` or `inTurn` is an error. Before, events went through PostgreSQL (`pg_notify`), because the worker was a process without sockets; that also limited them to 8 KB.
- Events are hints, not a reliable log: a client that was offline reloads its state when it reconnects.

**Implementation (Milestone 4).** Two private events: `player.building.changed` (a job started or finished, or units moved) and `player.research.changed`. They carry only an id, and the client then loads the new state.

**Buildings, armies, convoys and battles** are told of by area (21.1). Before stage 4d every change went to everyone, as events of their own.

**Armies and battles.** The arrival of an army is an ordinary `player.notification`. Participants are told by `player.notification` when a battle begins or ends, when an army joins, and when an army of theirs gets away or is destroyed. `player.trophy.awarded` tells a victor to load their trophies again.

**Implementation (Milestone 7).** Two private events keep a player's devices in step: `player.preferences.changed` and `player.grave.honored`. Owners and attackers are told by `player.notification` when an attack begins, when units come out or go inside, and when a building falls. There is no message for every strike.

**Timers (2027-01-01).** `world.catchup.changed` tells everybody how far the world has caught up after a downtime, at most twice a second, and with `state: null` that it is done (19.4).

**Since Milestone 8** `player.trade.changed` tells both parties that an offer was made or closed.

**Logistics overhaul.** World events `world.trade.changed` (an open listing appeared or closed), `world.market.changed` (a commodity's new stock and prices after an order), and since 2027-01-01 `world.market.moved` (all prices took a step, or an admin changed one: reload them). Owners are told by `player.notification` when a convoy arrives, is raided or turns to another store.

**Trade orders.** `player.tradeOrders.changed` tells the owner to ask again.

**Wonders.** One world event, `world.announcement`, carries a message for everybody (7.7). Owners are told by `player.notification` when a building runs out of upkeep, a toll is paid, the first wounded or scrap of a battle arrives, or trophies are carried off.

**Money (2027-01-01).** `player.bank.changed` tells a player to load their accounts again, `player.store.chosen` which store their orders are paid from, and `world.settings.changed` tells everybody that an admin changed the tariff or whether prices move. Since the same day the client fetches only the building that an event is about (`GET /api/buildings?ids=`), unless the building has an aura, which changes others too.

## 21.1 Sending by area (transition plan stage 4d, 2027-01-01)

A client is told about what it looks at, and not about the rest of the world. So what is sent does not grow with the world (18.16), and the fog of war (stage 7) only has to answer `nothing` in one place (4.5).

- **The client asks** with `area.watch`: the chunks on screen and around open cards, whether it looks from far away, and up to four things to follow wherever they go (what is selected or about to be attacked). It asks again when that changes.
- **The server answers** with `area.changed`, and sends the same event for every change after that. It contains what is new or different, and the ids of what is gone from view.
- **The server remembers what each client has** (`visibility/feed.ts`) and compares that with what it should see. A thing that leaves the view is taken away once, whether it moved or the client looked elsewhere. Rooms per chunk would be simpler, but they cannot tell that an army has left, or that it is on two chunks at once.

What a client gets of other players:

| What | When |
|---|---|
| A building | Its chunk is watched, or an army of the player is sent against it |
| An army | Its way crosses a watched chunk, or a chunk with a building of the player; or it attacks such a building; or an army of the player is sent against it. Once it has arrived, only its place counts |
| A convoy | Its way crosses a watched chunk, or an army of the player is sent against it |
| A battle | Its id, to load it: those who take part, watch its chunk or look from far away for every change, and everybody when it begins and ends, because graves are on every map |
| Settlements | From far away: how many buildings each owner has in squares of 4 x 4 tiles |
| Land | The whole world at the first look, then every zone that changed, wherever it is (6.4) |

- **Own things are never sent this way.** The event only says which of them changed, and the client loads them, because they have private details.
- **Nothing is tracked while it moves.** An army is sent to everyone who watches any chunk on its way when it gets its order. It may stay known to a client after passing through, always with its true position.
- **Land is sent for the whole world,** because borders are visible from far away and placement is checked against them. It is small: runs of tiles with the same owner, roughly 5 KB for a world of 128 x 128 tiles with 100 sources, and 130 KB for one of 1024 x 1024 with 2,000. The server remembers which version of the land each client has. Much larger worlds, and the fog of war, need it by area ([register](../backlog.md)).
- **Order.** Changes are sent at the end of the turn that made them, after the commit, and requests are answered in turns of their own. So a client never misses a change between its picture and the next event.
- **Starting over.** After connecting, and when the world has caught up (19.4), the client asks with `fresh: true`, and the server forgets what it had been told. During catching up nothing is sent.
- **If telling fails,** it is logged and the command still counts, because it has happened.
- **In code:** whatever changes a building, army, convoy or battle calls `publishChange` or `publishBattle` with its transaction. Nothing else has to know who is told.
- **`world.claims.changed`** tells everybody to load the claims again (20.2), when the number of a rare building changes. Placement checks need it for the whole world. A trade offer asks for the buildings of the other player when it is written.
- Events larger than 1 KB are compressed.

# 22. Administration and debugging

A usable administration interface is a requirement, not an optional convenience.

The initial version can use AdminJS or a lightweight custom interface backed by the administration API.

## 22.1 Player administration

Administrators must be able to:

- Search players.
- Inspect player accounts.
- View buildings.
- View armies.
- Inspect asset balances.
- View transaction histories.
- Suspend or restore player access.

## 22.2 Asset administration

Administrators must be able to:

- Add fungible assets.
- Remove fungible assets.
- Transfer unique assets.
- Modify building ownership.
- Inspect account balances.
- View and inspect ledger entries.
- Record a correction with a mandatory reason.

All changes must use the asset service and transaction ledger.

Direct editing of balance rows should not be the normal administrative workflow.

## 22.3 World administration

Administrators must be able to:

- Inspect tiles.
- Change terrain.
- Add resource deposits.
- Modify abundance.
- Spawn buildings.
- Remove buildings.
- Spawn armies.
- Modify army compositions.
- Start or end battles.
- Modify capital health.

## 22.4 Game configuration

Game balance values should be configurable without database schema migrations.

Examples:

```text
army_base_speed
army_size_coefficient
battle_resolution_interval
battle_engagement_radius
retreat_casualty_percentage
capital_protection_radius
capital_defence_bonus
building_storage_hours
game_speed_multiplier
```

Configuration changes should be audited.

## 22.5 World settings (2027-01-01)

Values that an admin changes while the game runs, per world. The default of each comes from the game configuration (22.4), and a world stores only what was changed (18.10). Commands read them in their own transaction, as they do the clock, so a change takes effect everywhere at once. The economy page (22.6) changes them.

| Setting | Default | Used by |
|---|---|---|
| `serverTariffPercent`: part of all the coins of each player that is taken each real day | 0 | The server tariff (9.8) |
| `marketDrift`: whether market prices move at random; if not, they go to their normal price or target | true | The market (10.6) |
| `marketTaxPercent`: part of the coins of each market order that the server takes | 0.5 | The market (10.6) |

Spreads were a setting for all commodities at once until the market got its own prices. They are now per commodity, like the other controls of the market (22.6).

## 22.6 The economy page (2027-01-01)

For administrators, on large screens only (owner's requirement), opened from the player menu. It changes the tariff, the market tax and whether market prices move at random, with a reason, and controls each commodity:

- **Set the price:** at once. It drifts on from there, back towards normal.
- **Target price:** the price covers half of the way there each day, within the limit per step, until the target is removed. What players do comes on top.
- **Spread**, and goods **added to or taken from the stock** (through the ledger).

It also shows what all this does:

- The coins in the world, and those of each player, in accounts and in open offers.
- **The server account** (9.9): what it holds, and how much of it came from tariffs and from market tax.
- **Coins created and destroyed per real day** (UTC), for two weeks, with the tariff and the market tax of each day. Created means paid out by a system account, destroyed means paid to one other than the server account. Net is created less destroyed, tariff and tax.
- **The price index:** what the market pays for a commodity now compared to its base price, on average, with 100 as the base price. For each day, what commodities really went for, weighted by what was traded.

All of it is worked out from the ledger when the page opens (`administration/economy.ts`), so nothing is recorded for it.

# 23. Data integrity, security and operational requirements

## 23.1 Transaction safety

The following actions must always be atomic:

- Trades.
- Asset transfers.
- Army deployment.
- Casualty application.
- Building construction.
- Capital destruction.
- Resource collection.
- Administrative asset adjustments.

Use one database transaction for each, in a turn of the world (4.3).

## 23.2 Idempotency

Commands that could be submitted more than once should support idempotency keys.

For example, retrying a trade acceptance request must not execute the trade twice.

Timers need none: handling one changes what it was read from (19.2).

## 23.3 Permissions

A player may only modify their own assets.

All ownership and permission checks must be performed server-side.

The client should never be trusted to provide an authoritative owner ID.

## 23.4 Database migrations

Use Drizzle migrations.

Maintain an ordered set of migrations:

```text
0001_initial_schema
0002_world_and_tiles
0003_asset_system
0004_buildings
0005_military
0006_battles
0007_trading
0008_research
```

Drizzle Kit numbers migrations from `0000` (the first is `0000_initial_schema`), so actual file names are offset by one from the list above. The order and one-migration-per-step intent are what matter. Generate migrations with `pnpm db:generate --name <description>`; they live in `packages/db/migrations`.

Do not modify existing production migrations once deployed.

Create new migrations for subsequent changes.

Game balance definitions should be separate from schema migrations.

## 23.5 Backups

Implement automatic PostgreSQL backups.

For the alpha:

- Daily full backup.
- More frequent transaction-log or point-in-time recovery capability when practical.
- Regular restore testing.

The database is the authoritative world state, so losing it effectively destroys the game world.

# 24. Testing requirements

Testing should be particularly important because the game progresses while players are offline.

## 24.1 Unit tests

Test individual game rules:

- Production calculations.
- Storage capacity.
- Army speed.
- Movement interpolation.
- Battle proximity.
- Casualty calculations.
- Retreat penalties.
- Capital radius.
- Trading calculations.

## 24.2 Integration tests

Test complete operations against a real PostgreSQL test database.

Important scenarios:

- Two players simultaneously constructing buildings.
- Two players simultaneously collecting resources.
- Multiple players trading the same assets.
- A building completing while its owner is offline.
- Multiple armies entering the same battle.
- Reinforcements arriving during combat.
- Several armies retreating independently.
- A player destroying an enemy capital.
- A server restart during an active battle.

## 24.3 Invariant tests

The following properties must always hold:

1. No asset can be spent twice.
2. No army can participate in two active battles simultaneously.
3. Unit quantities cannot become negative.
4. A completed trade cannot be reversed through normal player commands.
5. Every transfer of coins or unique assets is in the journal, and all goods that exist are what was gained less what was lost.
6. A destroyed capital provides no further protection or access to the main inventory.
7. A battle cannot resolve after being completed.
8. A timer that has been handled cannot be due again.
9. No building can be placed on the land of another player.
10. A player cannot alter another player's assets without explicit administrative permission.

**Two versions play the same game (stage 5).** `tools/replay-world.ts` takes a copy of a world and plays it on for some game days: everything that is due, and orders that are chosen by lot, for battles, raids, trade on the market, building, research and production. Nothing is left to chance, not even ids. It writes down every answer, every message and everything that the world has come to. Run it with the old and the new code on two equal copies, and compare the two files. They must be the same when only the structure has changed. With `--crash` the server dies several times a game hour, before it has saved what the world did by itself; that must make no difference either, apart from ids.

**Memory and database agree.** In the integration tests, the helper `createTestApp` compares the world in memory (4.4) with the database after every turn, and fails on any difference. Tests that edit tables directly use `t.edit`, after which the world is loaded again.

## 24.4 Performance testing

Initial target:

- 16 connected players.
- 64 × 64 world.
- Approximately 1,000 buildings.
- Hundreds of deployed armies.
- Several concurrent battles.
- Frequent trading and inventory operations.

These are initial engineering test targets, not imposed gameplay limits.

Run load tests with synthetic players and armies.

The objective is to identify database contention and inefficient queries before expanding the world.

# 25. Deployment

## 25.1 Initial hosting configuration

Use one Linux VPS.

Suggested starting resources:

- 2 virtual CPU cores.
- 4 GB RAM.
- 40 GB SSD.

This should be sufficient for initial testing, subject to actual workload measurements.

## 25.2 Docker configuration

The deployment should contain:

```text
docker-compose.yml

services:
    client:
        static frontend

    server:
        node.js API and background tasks (exactly one: see 4.3)

    database:
        PostgreSQL
```

A reverse proxy such as Caddy or Nginx provides HTTPS and routes requests to the application.

PostgreSQL data must use persistent storage.

## 25.3 Environments

Maintain at least:

- Development.
- Test.
- Alpha production.

Development should support accelerated game time and easily resettable worlds.

Production must have independent persistent storage and backups.

**Development and test setup (implemented).**

- `docker compose up -d db` runs PostgreSQL 18 on **host port 5433** (not 5432), so it never collides with a natively installed PostgreSQL. On first start, an init script also creates the `vanguard_test` database.
- Configuration comes from environment variables, validated with Zod at start-up (`apps/server/src/config.ts`). `.env.example` documents them all, and every variable has a development default.
- The API uses `API_HOST`/`API_PORT` rather than the generic `HOST`/`PORT`, because a generic `PORT` inherited from a parent process (e.g. a preview tool) once moved the API onto the client's port.
- Integration tests wipe the `vanguard_test` schema and re-apply every migration once per run, then truncate tables between tests.

# 26. Implementation roadmap

The MVP was built in vertical slices, milestones 1 to 8 below, and the owner declared it reached on 2027-01-01. Since then work proceeds goal by goal, as the owner asks for it; there is no roadmap. The milestones are kept as a record. Two points of the definition of done (section 28) are only partly met and are in the [long-term register](../backlog.md): territory claims (item 8), which borders have replaced (6.4), and administrator tools (item 21). Priorities for the architecture are in the [architecture review](../architecture-review.md).

## Milestone 1: Project foundation

Implement or initialise:

- Monorepo, including git set up (readme, gitignore, etc)
- TypeScript.
- React and Phaser.
- Fastify server.
- PostgreSQL.
- Drizzle.
- Authentication.
- Shared game definitions.

Acceptance criteria:

A player can register, log in and access a basic browser application connected to the server.

**Status: complete (2026-12-20).** Delivered: pnpm monorepo and git; shared terrain and resource definitions with a validating registry; Postgres via Docker with Drizzle migrations; username/password auth with server-managed sessions and an admin role; an authenticated Socket.IO connection; a worker process skeleton; and a React client with login and registration plus a Phaser terrain preview. Decisions are recorded in the sections above and in section 30.

## Milestone 2: World map

Implement:

- Tiled map import.
- Grid-based world storage.
- Terrain types.
- Resource deposits.
- Phaser rendering.
- Panning and zooming.
- Tile selection.
- World snapshot API.

Acceptance criteria:

Players can explore the same persistent map and see the same terrain and resource information.

**Status: complete (2026-12-20).** Delivered:
- deterministic world generator and Tiled import/export (6.6);
- world tables and transactional importer (18.2);
- snapshot API with bounding boxes (20.2);
- placeholder art and asset manifest (17.6);
- Phaser map with pan, zoom, selection, inspector and low-zoom simplification (17.7).

An integration test checks that two players receive byte-identical world snapshots.

## Milestone 3: Assets and buildings

Implement:

- Asset definitions.
- Fungible and unique assets.
- Asset accounts.
- Asset transactions.
- Building placement.
- Construction timers.
- Initial building definitions.
- Building inventories.
- Resource production.
- Manual and automatic collection.

Acceptance criteria:

Players can construct mines and lumbermills, accumulate resources, collect resources and inspect their inventories.

**Status: complete (2026-12-26).** Delivered:
- game clock with speed and pause (5.4);
- double-entry asset ledger with an audit command (9.5);
- data-driven capital, mine and lumbermill, with placement rules and construction timers (6.5, 7.2);
- event scheduler in the worker (19.2);
- production, manual collection and hourly automatic collection (8.3 to 8.5);
- real-time building and balance updates (21);
- building, inventory and economy interface (17.8).

A minimal capital was brought forward from Milestone 7, because automatic collection depends on it.

## Milestone 4: Research and manufacturing

Implement:

- Universities.
- Research definitions.
- Research progress.
- Factories.
- Manufacturing recipes.
- Production jobs.
- Barracks and outposts.

Acceptance criteria:

Players can unlock basic technologies, manufacture assets and recruit military units.

**Status: complete (2026-12-30).** Delivered:
- universities, factories, barracks and outposts (7.2);
- points-based research with production bonuses and unlocks (11.1);
- production jobs for manufacturing and recruitment (11.2, 12.2);
- unit definitions, garrisons and unit transfers (12.1, 12.2);
- tabbed inventory, research panel and spritesheet icons in menus (17.9);
- `pnpm reset` (6.6) and the [long-term register](../backlog.md).

Unit definitions and garrisons were brought forward from Milestone 5, because recruitment needs them.

## Milestone 5: Military movement

Implement:

- Unit definitions.
- Garrison accounts.
- Army formation.
- Army deployment.
- Continuous-coordinate movement.
- Time interpolation.
- Composition-based speed.
- Movement commands.
- Army selection interface.

Acceptance criteria:

Players can form different army compositions, deploy groups from military buildings and observe them moving around the world.

**Status: complete (2026-12-30).** Delivered:
- armies that deploy, split, merge, reinforce and are stationed (12.3);
- movement in straight lines with redirecting and stopping (12.4, 12.6), and speed by size and composition (12.5);
- Military Logistics research (11.1);
- armies on the map, army panel and Military menu (17.10);
- pinned resources and the full storage mark (17.10).

Joining battles, retreat and pursuit from 12.6 are part of Milestone 6.

## Milestone 6: Battles

Implement:

- Proximity scanner.
- Battle generation.
- Battle sides.
- Multiple participating players.
- Reinforcement.
- Combat rounds.
- Casualty calculation.
- Retreat.
- Pursuit.
- Battle history.

Acceptance criteria:

Two or more players can fight a persistent battle, reinforce it, retreat and pursue opposing armies, with the results persisting through server restarts.

**Status: complete (2026-12-30).** Delivered:
- battles that begin where armies meet, with several players per side (13);
- deterministic rounds with losses in the ledger (14);
- joining a side, retreat, truces and pursuit (13.4, 15);
- battles on the map, battle panel and history (17.11);
- named capitals (7.2).

Encounters are calculated rather than scanned for (13.2). The decisions behind the rules are in the [Milestone 6 plan](milestone-6-plan.md).

## Milestone 7: Capitals and protection

Implement:

- Capital construction.
- Multiple capitals per player.
- Automatic collection radius.
- Defensive bonuses.
- Restricted building placement.
- Capital sieges.
- Capital destruction.

Acceptance criteria:

Players can establish multiple protected regions, fight over capitals and expand into areas whose protecting capitals have been destroyed.

**Status: complete (2026-12-30).** Capital construction, multiple capitals, the automatic collection radius and restricted placement were delivered in Milestone 3. The scope grew at the owner's request:

- every building can be attacked, damaged, repaired and destroyed, not only capitals (16);
- armies go inside a garrison when it is their destination (12.6);
- buildings can have guards, and barracks and outposts a defensive setting (16.3, 16.4);
- trophies need at least 5 units on each side (14.7);
- pinned resources and honored graves follow the player to every device (17.10, 17.12).

## Milestone 8: Trading

Implement:

- Bank functionality.
- Trade offers.
- Barter.
- Gold-based trading.
- Escrow.
- Fungible asset transfers.
- Building transfers.
- Unique asset transfers.
- Transaction history.

Acceptance criteria:

Players can securely trade resources, military assets and buildings without losing assets through concurrent or duplicated transactions.

**Added by the owner and built with it:** farms, houses, food and builders' huts (7.5), and the battle depth proposal (14.3 to 14.12, 16.8). See the [Milestone 8 plan](milestone-8-plan.md). Complete 2026-12-31.

## Between Milestones 8 and 9: Logistics and commerce

The owner's scope of 2026-12-31: warehouses (8.9), convoys (8.10), trading posts and listings (10), a commodities market (10.6), continuous factories (11.2), crops and animals (8.7), and tags (9.7). See the [plan](../logistics-plan.md). Complete 2026-12-31.

## Between Milestones 8 and 9: Wonders

The owner asked to be surprised with new buildings, not all military. Ten buildings on general abilities (7.2, 7.6, 7.7, 8.11, 8.12, 12.7, 14.13) and nine research projects (11.1). See the [plan](wonders-plan.md). Complete 2026-12-31.

# 27. Future architectural extensions

The following features are deliberately outside the MVP but should fit within the architecture.

## 27.1 Persistent local simulations

Introduce individual simulation modules for active battles or other localised systems.

The global world can remain event-driven.

For example:

```text
Global World
    |
    ├── Economy: Event driven
    ├── Construction: Event driven
    ├── Trading: Transactional
    ├── Army movement: Timestamp based
    |
    └── Active Battle
            |
            └── Persistent local simulation
```

When a battle begins, its state can be loaded into a battle simulation.

When it finishes, the results are committed to the authoritative database.

## 27.2 Graphical combat

Create detailed visual battle representations using Phaser.

Individual graphical units can move, fight and react to one another.

Their positioning and animation need only be approximately consistent with authoritative combat results.

The client should be able to reconstruct battle visuals from battle state and recorded battle events.

## 27.3 Logistics

Future additions could include:

- Roads.
- Railways.
- Transport capacity.
- Shipping.
- Supply networks.

Warehouses, convoys and transfers between settlements exist since 2026-12-31 (8.9, 8.10).

This should be introduced as a distinct logistics subsystem.

## 27.4 Financial instruments

The existing asset system provides the foundation for:

- Share issuance.
- Debt.
- Bonds.
- Player-owned companies.
- Derivatives.
- Contracts.
- Market orders.
- Public exchanges.

These should be implemented as instrument-specific modules on top of the generic ownership and ledger infrastructure.

# 28. MVP definition of done

The MVP is considered complete when:

1. A shared world can host 16 registered players.
2. All players see a consistent world state.
3. Players can construct multiple buildings.
4. Geographic resources influence production.
5. Resources persist while players are offline.
6. Production without a store nearby requires manual collection.
7. Capitals provide land and defensive bonuses, and stores collect automatically.
8. Players hold territory with capitals and outposts (6.4).
9. Players can recruit and deploy multiple unit types.
10. Armies move continuously across the map.
11. Army speed depends on composition and size.
12. Hostile armies automatically encounter one another.
13. Battles can contain multiple armies and players on each side.
14. Battles persist and resolve periodically.
15. Reinforcements can join existing battles.
16. Retreating armies incur additional casualties.
17. Armies can pursue retreating enemies.
18. Capitals can be attacked and destroyed.
19. Players can manufacture and trade assets.
20. Asset transfers are auditable.
21. Administrators can inspect and modify the world.
22. The game continues progressing when no players are online.
23. Server restarts do not cause loss or duplication of game state.
24. The world has no predefined victory condition or forced end state.

---

# 29. Final architectural guidance

The most important implementation decision is to maintain a strong separation between **game state, game rules, timers and graphical presentation**.

For example:

- An army is a persistent game entity.
- Its composition is stored as assets.
- Its position is derived from movement parameters.
- Its encounter with another army is a game event.
- A battle is a separate persistent game entity.
- Its casualties are determined by the combat system.
- Its graphical representation is a client-side presentation of authoritative data.

This separation is what will make it possible to grow the game from the proposed event-driven prototype into a much more sophisticated persistent simulation.

I would resist introducing abstractions for hypothetical future systems unless they help solve an actual current problem. The exception is the asset ownership model, which deserves careful initial design because it is fundamental to the economic identity of the game.

The initial development should focus on making a small world economically and militarily interesting, rather than making a large number of systems.

**The ultimate test of the MVP is whether a handful of players can create their own interesting economic and military situations using these relatively simple mechanics, without the game needing to tell them what to do.**

---

# 30. Edit log

Changes to this specification, newest first. Each entry notes the sections affected. Design decisions are written into the relevant sections themselves; this log is the index.

| Date | Milestone | Sections | Change |
|---|---|---|---|
| 2027-01-02 | After M8 | 8.15, 12.4, 12.6, 12.8, 15.2, 30.1 | Owner's choices: armies go round water and mountains too, with encounters still predicted; a convoy with no way waits and then turns back. |
| 2027-01-02 | After M8 | 6.2, 8.10, 12.4, 12.8 (new), 13.2, 20.10, 30.1 | Path finding (owner's request), first for convoys: they go round water and mountains, and wait where there is no way. |
| 2027-01-02 | After M8 | 7.2, 7.4, 7.8 (new), 8.8, 9.9 (new), 10.6, 10.7 (new), 11.1, 18.4, 18.8, 19.2, 20.3, 20.5, 20.8, 21, 22.5, 22.6, 30.1 | Owner's requests: constructions can be cancelled and buildings taken down for scrap; each capital is dearer than the last; missing materials can be bought while ordering; trading posts take standing buy and sell orders; research can be queued; a market tax; the server keeps tariffs and tax in an account; selling defaults to the largest store. |
| 2027-01-02 | After M8 | 1.2, 2.1, 6.4, 6.5, 7.1, 7.2, 14.9, 16.1, 16.6, 17.2, 18.2, 20.2, 20.3, 21.1, 24.3, 28, 30.1 | Borders (owner's choice): capitals and outposts hold land that spreads over the terrain, outposts need a connection to a capital, and nobody else can build there. Replaces the protected circle and the claims. `protectionRadius` is now `supportRadius`, and only helps armies. Capital circles are shown only when selected. Worked out by zone, without a worker thread; the measurements are in 6.4. |
| 2027-01-02 | After M8 | 7.1, 7.2, 8.3, 8.4, 8.8, 8.9, 8.13, 8.14, 17.8, 17.18, 20.3 | Capitals no longer collect (owner's decision). Goods go by themselves only to a chosen store or a warehouse that collects. *Collect all* delivers at once and brings the rest to the main inventory; collecting around one capital is gone. `collectionRadius` is now `inventoryRadius`. |
| 2027-01-02 | After M8 | 17.2, 17.16, 17.18 | Interface for stage 6 (owner's requests): the stores window follows the map, limits are set in it, schedules start in the shipping tab, stores are chosen on the map, and the detail view shows supply lines and products. The server tariff appears as "Server Tax" in the history. No rule changed. |
| 2027-01-02 | After M8 | 7.2, 8.3, 8.8, 8.9, 8.10, 8.14 to 8.16 (new), 11.1, 12.6, 17.10, 17.16, 18.11, 19.2, 20.3, 20.10 | Transition plan stage 6: links from buildings to stores, convoy schedules, escorts, limits for single items, the recovery centre, and research for more convoys (owner's requests). |
| 2027-01-01 | After M8 | 18.16 | Measurements after stage 5. Two shortcuts in the military simulation make a world with many armies five times as fast. No game rule changed. |
| 2027-01-01 | After M8 | 7.2, 8.1, 8.3, 8.4, 8.6, 8.10, 8.13 (new), 10.5, 16.7, 20 | Transition plan stage 5e: the main inventory takes at most 20,000 of each item, and the new keep stores loot (owner's decisions). Stage 5 is complete. |
| 2027-01-01 | After M8 | 4.2 | Transition plan stage 5d: the rules of the economy that were still in the server moved into the engine, as functions without a database. No game rule changed. |
| 2027-01-01 | After M8 | 4.4, 11.2, 18.16, 19.2, 19.4, 24.3 | Transition plan stage 5c: production and the hourly collection happen in memory alone and are saved every 5 seconds or with the next command. After a crash they happen again. A continuous building uses one job row again and again. No game rule changed. |
| 2027-01-01 | After M8 | 9.5, 18.3, 18.16, 20.3, 24.3 | Transition plan stage 5b: goods and units leave the journal. There are totals per day, and events are kept for 30 days. The History tab shows both. |
| 2027-01-01 | After M8 | 4.4, 9.5, 18.16, 24.3 | Transition plan stage 5a: changes happen in memory first, and each turn saves once. `tools/replay-world.ts` shows that two versions of the code play the same world in the same way. No game rule changed. |
| 2027-01-01 | After M8 | 4.5, 6.7, 17.2, 18.16, 20.2, 20.6, 20.7, 20.10, 21, 21.1 (new) | Transition plan stage 4d: clients are told only about the area they look at, their own things, and armies on their way to their buildings. From far away the server sends settlements instead of buildings. Claims, a player's buildings and single battles have requests of their own. No game rule changed. Stage 4 is complete. |
| 2027-01-01 | After M8 | 4.5 (new) | Transition plan stage 4d, first step: one module decides what a player may know. No change to what anybody sees. |
| 2027-01-01 | After M8 | 4.3, 4.4, 5.6, 8.3, 13.2, 18.9, 18.16, 19, 21, 23 | Transition plan stage 4c: timers are read from the world, in one fixed order, and `scheduled_events` is gone. Everything overdue happens before a command, hourly collections too. Players see when the world catches up. A player who returns in time has no last collection. Collecting saves all buildings in one statement. |
| 2027-01-01 | After M8 | 4.3, 4.4 (new), 10.2, 18.16, 19, 20.9, 23.1, 24.3 | Transition plan stage 4b: the world is in the memory of the server, saved with every change and compared with the database in all integration tests. What is overdue gets a transaction of its own. No row locks. `pnpm world:verify`; seeding and importing refuse while a server runs. No change to the rules of the game. |
| 2027-01-01 | After M8 | 3.2, 4.1, 4.2, 4.3 (new), 18.16 (new), 19.3, 21, 25.2 | Transition plan stages 4.0 and 4a: the worker runs inside the server, everything that changes the world takes turns in one queue, one server per world, live events are sent after the commit without PostgreSQL, and requests with hundreds of ids are gone from every command. No rule of the game changed. |
| 2027-01-01 | After M8 | 10.6 | Orders move prices less: depth is 10 times as large for raw materials and 3 times for food, and their effect halves in 12 hours instead of 24 (owner's decision). |
| 2027-01-01 | After M8 | 8.8, 9.8, 17.8, 18.13, 18.15 (new), 20.4, 20.13, 21 | Orders can be paid automatically, from the fullest store or account and then the next; or goods from one chosen store (owner's request). |
| 2027-01-01 | After M8 | 17.8 | The top bar counts coins in all accounts and pinned goods in all stores (owner's request). |
| 2027-01-01 | After M8 | 10.6, 17.16, 18.11, 18.14 (new), 19.3, 20.11, 21, 22.5, 22.6 | Transition plan stage 3: market prices drift by themselves, recover from orders and have charts; spreads per commodity; merchants; admin controls. No outside price service (owner's decision). |
| 2027-01-01 | After M8 | 5.6, 7.2, 8.1, 8.8, 8.12, 9.8 (new), 10.2, 10.4, 10.6, 16.7, 18.13 (new), 20.4, 20.9, 20.11, 20.13 (new), 21, 22.5, 22.6 (new) | Transition plan stage 2: coins are in accounts and no longer an item; banks hold and lose money; the server tariff; the economy page. |
| 2027-01-01 | After M8 | 6.7 (new), 17.2, 17.7, 20.2, 21 | Transition plan stage 1: the map in chunks with an overview, three levels of detail, and events that reload one building. |
| 2027-01-01 | After M8 | 5.4, 5.6 (new), 7.2, 8.3, 10, 18.4, 18.9, 18.10, 19.2, 19.3, 20.9, 22.5 (new) | Transition plan stage 0: old events and jobs are deleted; free foundings have their own table; trade expiry and time away follow real time; world settings. |
| 2027-01-01 | After M8 | 7.2, 8.9, 11.1, 20.3 | Storage buildings state whether they collect and supply; the fulfilment centre does neither. Buildings and research can cost any mixture of resources and items, coins included (owner's request). |
| 2027-01-01 | After M8 | 17.10 | The mark of a full storage stays; it disappeared after updates when the browser's clock was behind the server's. |
| 2027-01-01 | After M8 | 17.18 | Stores show only goods that the player has (owner's decision). |
| 2027-01-01 | After M8 | 17.1, 17.7 to 17.17, 17.18 (new), 3.3 | New interface: six sections, cards and sheets, slots with dragging, orders and placement on an uncovered map, and a layout for phones (owner's request, design by Claude). Client only. |
| 2026-12-31 | After M8 | 7.2, 7.6, 7.7, 9.7, 11.1, 18.12 | Ten new buildings and nine research projects; auras, upkeep, limits and tags on buildings (owner's request, design by Claude). |
| 2026-12-31 | After M8 | 8.10 to 8.12, 14.7, 20.3 | Railways, tolls on convoys, and museums that earn coins with trophies. |
| 2026-12-31 | After M8 | 12.1, 12.7, 14.13, 17.17, 20.12, 21 | Radio towers, decoys, hospitals and scrapyards; how the client describes abilities. |
| 2026-12-31 | After M8 | 8.7, 7.2, 7.5, 9.7, 11.2 | Crops, sunflowers, chicken and cow farms, fisheries; tags, so that several goods meet one need (owner's scope). |
| 2026-12-31 | After M8 | 8.1, 8.3, 8.8, 8.9, 14.9 | Warehouses: storage, collecting before capitals, supplying buildings and armies, paying from them (owner's scope). |
| 2026-12-31 | After M8 | 8.10, 2.2, 18.5, 18.11, 20.10, 27.3 | Convoys between stores, and raids on them (owner's scope). |
| 2026-12-31 | After M8 | 7.2, 10.1 to 10.5, 18.8, 20.5 | Trading posts in place of banks, open listings, delivery of goods by convoy (owner's scope). |
| 2026-12-31 | After M8 | 10.6, 9.5, 18.11, 20.11 | Commodities market at the bank, and coins (owner's scope). |
| 2026-12-31 | After M8 | 11.2 | Factories can work continuously (owner's decision). |
| 2026-12-31 | After M8 | 2, 9.3, 17.6, 17.16, 18.4, 20.3, 21, 26, 30.1 | Client, schema, routes and events of the above; new questions. |
| 2026-12-31 | 8 | 2, 7.2, 7.5, 18.4, 18.9 | Farms, houses that eat food, people, and builders' huts (owner's scope). |
| 2026-12-31 | 8 | 2, 11.1, 11.2, 12.1, 12.5, 14.3, 14.8 to 14.12, 15.1, 16.2, 16.7, 16.8, 18.5, 18.6, 20.6 | Battle depth (owner's scope): unit kinds and counters, new units, items and research, surroundings, stances, supplies, lasting wounds, defensive fire and bombardment. |
| 2026-12-31 | 8 | 10, 17.15, 18.8, 20.5, 21, 26 | Trading: banks, offers, escrow, building handover, delivery of units with safe conduct. |
| 2026-12-31 | 8 | 30.1 | Questions about the rules above. |
| 2026-12-31 | After M7 | 12.3, 18.5, 20.6 | Size tiers, random army names that follow the size, and renaming, in place of "Army 1" (owner's decision). |
| 2026-12-31 | After M7 | 17.3, 17.6, 17.10, 17.11, 17.14, 18.1 | A colour for every player; army icons by size tier; armies and builders are made grey and tinted (owner's decision). |
| 2026-12-31 | After M7 | 7.4 | Buildings can house more builders; no building does yet. `construction.maxProjects` is now `baseBuilders` (owner's decision). |
| 2026-12-31 | After M7 | 5.5, 20.2 | Day counter for the time of the world; events are dated in real time, from a stored timeline of the clock (owner's decision). |
| 2026-12-31 | After M7 | 7.4, 18.4, 18.9, 20.3 | New section: five building projects at a time, others queued (owner's decision). |
| 2026-12-31 | After M7 | 16.5, 9.5, 18.9, 20.3 | Repairs take 20 minutes and are interrupted by a hit, with a refund. |
| 2026-12-31 | After M7 | 17.6, 17.14 | New section: builders on the map. |
| 2026-12-31 | After M7 | 11.2, 7.2, 18.4, 20.3 | Continuous recipes, first used by the owner's oil refinery. |
| 2026-12-31 | After M7 | 8.3, 18.9 | Automatic collection ends 12 game hours after a player has left (owner's decision). |
| 2026-12-31 | After M7 | 12.3 | New armies get the lowest free number (owner's decision). |
| 2026-12-31 | After M7 | 30.1 | Three questions about the rules above. |
| 2026-12-30 | M7 | 26, 30.1 | Milestone 7 complete. Hiding in a garrison is settled; territory claims moved to Milestone 9 (owner's decision). |
| 2026-12-30 | M7 | 17.10, 17.12, 17.13, 20.1 | Client for sieges, damage and guards; pins and honored graves are kept on the server. |
| 2026-12-30 | M7 | 18.2, 18.4 to 18.7, 18.9, 20.3, 20.6, 20.7, 21 | Migrations `0009` and `0010`; routes and events for attacking, stationing, repair and the defensive setting. `CAPITAL_SIEGE_RESOLUTION` is not needed. |
| 2026-12-30 | M7 | 16 | Rewritten: attacking, guards, defensive setting, damage and repair, defence bonus, destruction with 50% loot (owner's decision). |
| 2026-12-30 | M7 | 14.3, 14.7 | Defence bonus in the combat formula; trophies need 5 units a side at one time. |
| 2026-12-30 | M7 | 12.2, 12.3, 12.6 | Capitals and universities house units too; orders to station and attack; armies go inside on arrival. |
| 2026-12-30 | M7 | 8.5, 8.6, 9.5, 11.1, 11.2 | Damage stops production, jobs and research at the moment of the first hit; saved research progress; new transaction types. |
| 2026-12-30 | M7 | 2.1, 2.2, 6.5, 7.2, 7.3 | Every building can be destroyed, not only capitals (owner's decision). A lost last capital is replaced free. |
| 2026-12-30 | After M6 | 6.6 | Alpha World is 128×128 tiles, with a new map. |
| 2026-12-30 | After M6 | 17.7, 17.12, 20.7 | Pinch to zoom; graves and "Honor the fallen"; trophies tab; one panel at a time on small screens. |
| 2026-12-30 | After M6 | 9.1, 14.7, 20.4 | Trophies for the victors: the first unique items besides buildings. |
| 2026-12-30 | After M6 | 14.1, 14.3, 18.6 | Battle names and seeds; luck between sides of similar strength. |
| 2026-12-30 | After M6 | 7.2, 8.6, 30.1 | Capitals supply 10 wood and 10 iron per game day; the first mine and lumbermill are free. |
| 2026-12-30 | M6 | 26, 30.1 | Milestone 6 complete. The question of how to find encounters is settled; new open questions about battles. |
| 2026-12-30 | M6 | 17.4, 17.6, 17.11 | Battles on the map, battle sheet, battle panel, capital name plates. |
| 2026-12-30 | M6 | 9.5, 18.4, 18.5, 18.6, 18.9, 20.3, 20.6, 20.7, 21 | Battle tables, `MILITARY_UPDATE`, `BATTLE_LOSSES`, battle, pursuit and naming routes, and events. |
| 2026-12-30 | M6 | 15 | Moving in a battle is a retreat; losses, truce, turning around; pursuit by interception. |
| 2026-12-30 | M6 | 14 | Round formula with wounds; values of `GAME_CONFIG.battle`. |
| 2026-12-30 | M6 | 12.6, 13 | Encounters are calculated instead of scanned; how armies take sides; peace between winners. |
| 2026-12-30 | M6 | 7.2 | Named capitals. |
| 2026-12-30 | M5 | 26, 30.1 | Milestone 5 complete. Open question on how to find encounters. |
| 2026-12-30 | M5 | 17.3, 17.6, 17.10 | Armies on the map, orders, army sheet, pinned resources and the full storage mark. Corrected: the placeholder generator never overwrites existing art. |
| 2026-12-30 | M5 | 18.5, 18.9, 20.6, 21 | `armies` table, `ARMY_ARRIVAL`, army endpoints and events. |
| 2026-12-30 | M5 | 12.1–12.6 | Rules for forming, changing and moving armies; only the current leg is stored; speed values. |
| 2026-12-30 | M5 | 11.1 | Military Logistics. |
| 2026-12-30 | M4 | 6.6 | `pnpm reset` for starting over, optionally with a new map. |
| 2026-12-30 | M4 | 7.2 | University, factory, barracks and outpost defined; the oil rig added to the Milestone 3 table. |
| 2026-12-30 | M4 | 8.3, 8.5, 9.5 | Units are never collected; research bonuses on production; new transaction types and system accounts. |
| 2026-12-30 | M4 | 11.1 | Research by points only, one project at a time (owner's decision); progress calculated rather than stored. |
| 2026-12-30 | M4 | 11.2 | Production jobs: batches without queues, inputs from the central inventory (owner's decision). |
| 2026-12-30 | M4 | 12.1, 12.2 | Unit statistics; recruitment as a job; garrisons; instant transfer within 6 tiles (owner's decision). |
| 2026-12-30 | M4 | 17.6, 17.9 | Item and unit sheets, spritesheet icons in menus; new section on the research and manufacturing client. |
| 2026-12-30 | M4 | 18.5, 18.7, 18.9 | Implementation notes for research and job tables; definition tables not needed. |
| 2026-12-30 | M4 | 20.3, 20.8, 20.9, 21 | Job, transfer and research routes with error codes; two new private events. |
| 2026-12-30 | M4 | 26, 30.1 | Milestone 4 marked complete; postponed items moved to the long-term register. |
| 2026-12-26 | Docs | 20.3 | Corrected: another player's building id returns its public fields, not a 404. Behaviour is unchanged. |
| 2026-12-26 | M3 | 3.3 | Client may use game-engine for display only; wall-clock ban extended to the server's rule modules. |
| 2026-12-26 | M3 | 5.4 | New section: game clock implementation, timestamp convention, speed limits, client synchronisation. |
| 2026-12-26 | M3 | 6.5, 6.6 | Placement rules in detail (one building per deposit, circular protection, serialised construction); `world:import --replace` refused once a world is in use. |
| 2026-12-26 | M3 | 7.2, 16 | Implemented definitions for capital, mine and lumbermill; starting grant and free first capital; which capital features remain for M7. |
| 2026-12-26 | M3 | 8.3, 8.4, 8.5 | Automatic collection once per game hour (owner's decision); collect-all options; whole-unit production arithmetic; inspection never writes. |
| 2026-12-26 | M3 | 9.5 | Ledger implementation: balanced entries, system accounts, append-only triggers, `ledger:verify`. |
| 2026-12-26 | M3 | 17.6, 17.7, 17.8 | Building spritesheet; new section on the economy and building client. |
| 2026-12-26 | M3 | 18.3, 18.4, 18.9 | Implementation notes for the clock, asset, building and event tables. |
| 2026-12-26 | M3 | 19.2, 19.3 | Event processing: one transaction per event, due time as "now", retries, repeating events. |
| 2026-12-26 | M3 | 20.2, 20.3, 20.4, 20.9 | Building, asset and first admin routes with error codes. |
| 2026-12-26 | M3 | 21 | Transactional event delivery through PostgreSQL notifications; new events and world rooms. |
| 2026-12-26 | M3 | 26, 30.1 | Milestone 3 marked complete; Milestone 7 scope reduced; open questions updated. |
| 2026-12-20 | M2 | 6.6 | New section: map source of truth, procedural generator algorithm, Tiled conventions, validation and import workflow. |
| 2026-12-20 | M2 | 17.6, 17.7 | New sections: provisional art conventions and asset manifest; map client implementation (layout, GameBridge, camera, selection, low-zoom simplification). |
| 2026-12-20 | M2 | 18.2 | World table implementation notes: world `key`, text definition keys, `resource_id` in place of `asset_definition_id`, claims deferred. |
| 2026-12-20 | M2 | 20.2 | World API implementation, snapshot encoding, bounding-box rules and errors. |
| 2026-12-20 | M2 | 26 | Milestone 2 marked complete. |
| 2026-12-20 | M1 | 3.1 | Recorded adopted versions; TypeScript 6.0 instead of 7 (typescript-eslint compatibility); internal packages consumed as TypeScript source, no build step. |
| 2026-12-20 | M1 | 3.3 | Documented the implemented package layout and dependency rules; database code in `packages/db`; seeds in the server; lint-enforced game-engine isolation and `Date.now()` ban. |
| 2026-12-20 | M1 | 6.2, 6.3 | Defined the terrain definition format (`constructionPolicy`, `naturalResources`), abundance grades with production multipliers, and start-up validation of all definitions. |
| 2026-12-20 | M1 | 18.1 | Documented the implemented player tables: case-insensitive unique usernames, `role` and `status` enums, self-describing `password_hash`, new `sessions` table. |
| 2026-12-20 | M1 | 19.3 | Worker periodic task runner and session purge task. |
| 2026-12-20 | M1 | 20, 20.1 | API error envelope and conventions; health endpoint; session design; development-only plain-text password storage with a ready scrypt path; admin seed. |
| 2026-12-20 | M1 | 21 | Socket.IO cookie authentication, session rooms, `session.ready` event, shared typed event maps, dev proxy topology. |
| 2026-12-20 | M1 | 23.4 | Drizzle Kit's `0000_` migration numbering. |
| 2026-12-20 | M1 | 25.3 | Development database on port 5433, test database, environment configuration, `API_HOST`/`API_PORT`. |
| 2026-12-20 | M1 | 26 | Milestone 1 marked complete. |

## 30.1 Open questions

- **Ways over land (12.8, 2027-01-02).** Claude chose these: armies are a movement class of their own that the same terrain stops; a scheduled convoy with no way is not sent; battles and guns reach across water and mountains; a building in the middle of a lake can be left in a straight line but not reached.

- **Rules of 7.8 to 10.7 chosen without review (2027-01-02).** Claude decided these: the second capital costs 3 times the list price; a free building gives back no materials; a building must be emptied first and cannot be removed under attack; the market tax is rounded up and does not touch trades between players; the market fills a trade order only when prices step, at its own price; a queued project is paid when ordered and cannot be cancelled.
- **Farming scrap (7.8).** A cheap building built and taken down gives 100 to 1000 scrap for a few materials and an hour of a builder. It does not matter while scrap is useless. Before scrap gets a use, should the yield follow the cost of the building?

- **Borders chosen without review (6.4).** The owner asked for land held by capitals and extended by outposts, with the older source keeping what both reach. Claude decided these: an outpost stops holding land as soon as it is damaged, not only when it is destroyed; a connection passes through the land of others; what stands on land that changes hands keeps working. Should buildings on the land of somebody else suffer in any way?
- **Links to capitals (8.14).** Only storage buildings can be linked, so nothing is delivered to the main inventory by itself since capitals stopped collecting (8.3). Should a building within 10 tiles of a capital be able to choose it?
- **Escorts that are late (8.15).** A scheduled convoy is skipped until the next departure if its escort is not back. It could instead leave the moment the army returns.
This list is for undecided rules of the MVP. Work that is deliberately postponed is in the [long-term register](../backlog.md).

- **Transition plan.** Questions about the move to a real-time world, banks, the market and storage caps, with proposed answers, are in the [architecture review](../architecture-review.md), section 6.5.
- **Idempotency keys (23.2).** Per project instructions, idempotency hardening is out of scope for the MVP; DB transactions and the queue of the world (4.3) are the reliability mechanism. Revisit before the public alpha.
- **Password hashing.** Plain-text storage must be switched to `scrypt` before any public deployment (20.1).
- **Battle rules chosen without review (13 to 15).** Claude decided the following at the owner's request, and they are easy to change: armies of different players always fight when they meet; a truce of 30 minutes after a retreat; winners stay at peace until one of them gets an order.
- **Siege rules chosen without review (16).** The owner asked Claude to use its judgement for these: guards go home after the fight; the defensive setting is off at first, respects truces and is private; captured equipment joins the army that struck the last blow.
- **Income while away (8.3).** Collection stops after 12 hours, but the capital's daily income goes on. Should it stop too?
- **"The convoy is not needed" (8.10).** The owner's brief says this about convoys. Claude read it as: a player does not have to build or own a convoy to send goods. If it meant that trades should also work without the journey, delivery can be made instant in `trade/delivery.ts`.
- **Logistics rules chosen without review (8.7 to 8.10).** Claude decided these: goods move by hand only near a capital; costs are paid from warehouses anywhere; a raid takes part of a convoy rather than all of it; convoys cannot be recalled.
- **Coins in open offers (9.8).** They are in nobody's account, so they are neither taxed nor raided. Offering all of one's coins over midnight avoids the tariff, and offering them before an attack saves them. Should the tariff count them?
- **Money rules chosen without review (9.8).** Claude decided these: income that fits nowhere is lost; a bank is frozen until it is repaired, not only while it is attacked; the tariff is due at midnight UTC and also takes coins from frozen accounts.
- **Rules of the limit chosen without review (8.13).** Claude decided these: plunder from convoys goes to a keep too, not only loot from buildings; a damaged keep still takes loot; what comes back to a player may exceed the limit; a keep costs 400 wood and 600 iron.
- **Market rules chosen without review (10.6).** Claude decided these: orders are carried out at once rather than by convoy; prices do not recover over time, so a commodity that everybody sells and nobody buys stays cheap.
- **Wonders chosen without review (7.6 to 8.12, 12.7, 14.13).** Claude decided these: auras of one type do not add up; tolls cannot be avoided except by another route; museums lose all their trophies when they fall; the only Clock Tower goes to whoever begins it first, not whoever finishes.
- **Limits and trade (7.7).** Somebody who is given a second museum in a trade may keep both. Should the limit apply to trades as well?
- **Inflation from recovering prices (10.6).** A price forgets sales, so large stores can be sold over and over at good prices. Is the tariff enough, or should the market buy less per day?
- **Decoys and trophies (14.7).** Inflatable tanks count towards the 5 units a side needs for a trophy, so two friends could stage battles with them. Should they be left out?
- **Trading posts of existing players (10.3).** Players who had a bank for trading now need a trading post as well. Should they be given one?
- **Trade rules chosen without review (10).** Claude decided these: a building on offer still works for its seller; trophies cannot be asked for; units march with safe conduct against the other party only.
- **Ammunition at the start (14.9).** The starting grant has none, so early battles are fought at 40% strength and take much longer. Should new players be given some?
- **Food and people (7.5).** All food is equal: a steak feeds as many as a potato. Should better food do more? Claude also chose that the oldest houses eat first and that only builders' huts need people. Should other buildings need workers later?
- **Storage of continuous buildings (11.2).** Manufactured goods have no storage limit, so a refinery that nobody collects from keeps going until the crude oil is used up. Should it stop at some amount, as mines do after 12 hours?
- **Names of armies (12.3).** Claude chose that losses in battle do not rename an army, and that names given by players also follow the size if they contain a tier word.
- **Refund of interrupted repairs (16.5).** Claude chose a full refund. Losing the materials would make harassing repairs a tactic.
- **Fair starting positions.** Players choose where to found their first capital (7.2), so early players can take the best land, and nothing guarantees 16 players a fair share of deposits. Acceptable for testing; revisit when balancing.
- **Economy balance.** All costs, rates, times and the starting grant are first guesses.
- **Audit of clock changes.** Changes to game speed are logged but not stored in an audit table (22.4). In the [long-term register](../backlog.md).
- **Map balance.** The generated map is a first pass: hills form large connected plateaus, and some edges are land rather than coast. Tune the generator settings or hand-edit in Tiled once real playtesting starts.
