Note: Claude / LLM agents, please ignore this file. It contains outdated context and is no longer source of truth

# Vanguard developer guide

A practical introduction to the codebase: how the parts fit together, where to find things, and how to make a change in each area. It describes the code as of Milestone 3 (2026-12-26).

**How this relates to the specification.** [specification.md](specification.md) is the source of truth for game rules, architecture and APIs. This guide explains how to _work with_ the code that implements it. Where they disagree, the specification wins, and the guide needs fixing.

> [!TIP]
> In a hurry? Read [1. Quick start](#1-quick-start), [2. The big picture](#2-the-big-picture) and [4. Key concepts](#4-key-concepts), then follow a tutorial from [12. Tutorials](#12-tutorials).

## Contents

1. [Quick start](#1-quick-start)
2. [The big picture](#2-the-big-picture)
   - [Processes](#21-processes) · [Packages](#22-packages) · [Where do I find…?](#23-where-do-i-find) · [Libraries](#24-libraries-worth-knowing)
3. [Configuration and startup](#3-configuration-and-startup)
   - [Environment variables](#31-environment-variables) · [Configuration files](#32-configuration-files) · [Commands](#33-commands) · [What happens at startup](#34-what-happens-at-startup)
4. [Key concepts](#4-key-concepts)
   - [The server decides](#41-the-server-decides) · [Definitions](#42-definitions-game-content-is-data) · [Game time](#43-game-time) · [Ledger](#44-the-asset-ledger) · [Production](#45-production-is-calculated-not-simulated) · [Scheduled events](#46-scheduled-events) · [Transactions and locks](#47-transactions-and-locks)
5. [Database](#5-database)
   - [Setup](#51-setup-and-access) · [Overview](#52-how-the-tables-relate) · [Tables](#53-what-each-table-is-for) · [Schema code](#54-the-schema-in-code) · [Queries](#55-querying-with-drizzle) · [Migrations](#56-migrations) · [Useful SQL](#57-useful-sql) · [Resetting](#58-resetting-the-database)
6. [Shared package](#6-shared-package-appsshared)
7. [Game engine](#7-game-engine-packagesgame-engine)
8. [Server](#8-server-appsserver)
   - [Layout](#81-layout) · [Context](#82-context-how-code-gets-its-dependencies) · [Routes](#83-anatomy-of-a-route) · [Errors](#84-errors) · [Service map](#85-service-map) · [Walkthrough](#86-walkthrough-building-a-mine) · [Real-time](#87-real-time-events) · [Worker](#88-the-worker) · [Authentication](#89-authentication)
9. [API reference](#9-api-reference)
10. [Client](#10-client-appsclient)
    - [Layout](#101-layout) · [State](#102-state) · [Phaser](#103-the-map-phaser) · [Bridge](#104-gamebridge-connecting-react-and-phaser) · [Maps and art](#105-maps-and-art)
11. [Testing](#11-testing)
12. [Tutorials](#12-tutorials)
    - [New building](#121-add-a-building-type) · [New endpoint](#122-add-an-endpoint) · [New timed event](#123-add-a-timed-event) · [New table](#124-add-a-table)
13. [Debugging and troubleshooting](#13-debugging-and-troubleshooting)
14. [Conventions and checklist](#14-conventions-and-checklist)
15. [Glossary](#15-glossary)

---

## 1. Quick start

**You need** Node.js 26, pnpm and Docker Desktop (running).

```sh
pnpm install
cp .env.example .env
docker compose up -d db
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Open <http://localhost:5173> and log in as `admin` / `admin123`, or register a new player.

**A five-minute tour as `admin`:**

1. Zoom in and click a grassland, forest, hills or desert tile. Choose **Found** to place your free capital.
2. Click a tile with an ore icon near it and build a **Mine**.
3. Set the speed in the top bar to `600×`. The mine finishes in about 12 seconds.
4. Open **Buildings** and **Economy** on the left. Every game hour the capital collects from the mine by itself.

**Before you commit**, these three must pass:

```sh
pnpm typecheck
pnpm lint
pnpm test
```

> [!WARNING]
> Passwords are currently stored **as plain text** (`PASSWORD_SCHEME=plain`). Never reuse a real password, and never deploy publicly with this setting.

---

## 2. The big picture

Vanguard is a **modular monolith**: one codebase and one database, split into modules with clear boundaries.

### 2.1 Processes

`pnpm dev` starts three processes. PostgreSQL runs separately in Docker.

```mermaid
flowchart LR
    B["Browser<br/>React + Phaser"]
    V["Vite dev server<br/>:5173"]
    A["API server<br/>Fastify + Socket.IO<br/>:3000"]
    W["Worker<br/>timed events"]
    D[("PostgreSQL<br/>:5433")]

    B -->|"page, /api, /socket.io"| V
    V -->|"proxies /api and /socket.io"| A
    A <-->|"SQL"| D
    W <-->|"SQL"| D
    D -.->|"NOTIFY"| A
    A -.->|"live events"| B
```

| Process    | Entry point                                                   | Job                                                                          |
| ---------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| API server | [bootstrap/api.ts](../apps/server/src/bootstrap/api.ts)       | Answers requests, holds the live socket connections                          |
| Worker     | [bootstrap/worker.ts](../apps/server/src/bootstrap/worker.ts) | Makes things happen at their time: finishing buildings, automatic collection |
| Vite       | [vite.config.ts](../apps/client/vite.config.ts)               | Serves the client in development                                             |

The API server and the worker never talk to each other directly. They share the database, and all game state lives there. Either can be restarted at any time without losing anything.

### 2.2 Packages

This is a pnpm workspace. Each package is imported by name, for example `import { gameTimeAt } from '@vanguard/game-engine'`.

```mermaid
flowchart TD
    client["@vanguard/client<br/>apps/client"]
    server["@vanguard/server<br/>apps/server"]
    engine["@vanguard/game-engine<br/>packages/game-engine"]
    db["@vanguard/db<br/>packages/db"]
    shared["@vanguard/shared<br/>apps/shared"]

    client --> shared
    client -->|"display only"| engine
    server --> engine
    server --> db
    server --> shared
    engine --> shared
    db --> shared
```

| Package         | Contains                                                                                       | Must not contain                                         |
| --------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **shared**      | Game content (terrain, resources, buildings), request and response formats, socket event types | Logic                                                    |
| **game-engine** | Game rules as pure functions                                                                   | React, Phaser, HTTP or database code (checked by ESLint) |
| **db**          | Table definitions, migrations, the connection                                                  | Game rules                                               |
| **server**      | HTTP routes, services that load data, apply rules and save results, the worker                 | Rules that belong in the engine                          |
| **client**      | Everything the player sees                                                                     | Decisions about what is allowed                          |

There is **no build step** between packages. They export TypeScript source directly, so a change in `shared` is picked up everywhere at once.

### 2.3 Where do I find…?

| I want to…                                           | Look in                                                                                                              |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Change a cost, build time or production rate         | [definitions/buildings.ts](../apps/shared/src/definitions/buildings.ts)                                              |
| Change the starting resources or collection interval | [definitions/game-config.ts](../apps/shared/src/definitions/game-config.ts)                                          |
| Change terrain or resource types                     | [terrain.ts](../apps/shared/src/definitions/terrain.ts), [resources.ts](../apps/shared/src/definitions/resources.ts) |
| Change the format of a request or response           | [apps/shared/src/schemas/](../apps/shared/src/schemas)                                                               |
| Change where buildings may be placed                 | [buildings/placement.ts](../packages/game-engine/src/buildings/placement.ts)                                         |
| Change how production is calculated                  | [economy/production.ts](../packages/game-engine/src/economy/production.ts)                                           |
| Change units, or how battles are decided             | [units.ts](../apps/shared/src/definitions/units.ts), [military/combat.ts](../packages/game-engine/src/military/combat.ts)|
| See or change a database table                       | [packages/db/src/schema/](../packages/db/src/schema)                                                                 |
| Find the code behind a URL                           | `routes.ts` in the matching folder of [apps/server/src/](../apps/server/src)                                         |
| See what happens when a player builds                | [buildings/construction.ts](../apps/server/src/buildings/construction.ts)                                            |
| See what happens when resources move                 | [assets/ledger.ts](../apps/server/src/assets/ledger.ts)                                                              |
| See how trading works                                | [apps/server/src/trade/](../apps/server/src/trade)                                                                   |
| Add something that happens later                     | [scheduler/](../apps/server/src/scheduler)                                                                           |
| Change a panel or button                             | [cards/](../apps/client/src/cards), [windows/](../apps/client/src/windows), then [ui/](../apps/client/src/ui) for the pieces |
| Change how the map is drawn                          | [scenes/WorldScene.ts](../apps/client/src/game/scenes/WorldScene.ts)                                                 |
| Replace art                                          | [apps/client/public/assets/](../apps/client/public/assets) and its `manifest.json`                                   |
| Understand _why_ something is the way it is          | [specification.md](specification.md), starting from the edit log in section 30                                       |

### 2.4 Libraries worth knowing

You do not need all of these at once. Learn the ones for the area you want to work in.

| Library                                               | Used for                                       | Area           | Learn                                       |
| ----------------------------------------------------- | ---------------------------------------------- | -------------- | ------------------------------------------- |
| [TypeScript](https://www.typescriptlang.org/docs/)    | Everything                                     | All            | Union types, generics, `as const satisfies` |
| [Zod](https://zod.dev)                                | Checking data at runtime and deriving its type | shared, server | `z.object`, `z.infer`                       |
| [Fastify](https://fastify.dev/docs/latest/)           | HTTP server                                    | server         | Routes, hooks                               |
| [Drizzle ORM](https://orm.drizzle.team/docs/overview) | Tables and queries in TypeScript               | db, server     | Select, insert, transactions                |
| [Socket.IO](https://socket.io/docs/v4/)               | Live events                                    | server, client | Rooms                                       |
| [React](https://react.dev/learn)                      | Panels, menus, forms                           | client         | Hooks, especially `useEffect`               |
| [Phaser](https://docs.phaser.io/)                     | The map                                        | client         | Scenes, game objects, cameras               |
| [Vitest](https://vitest.dev/guide/)                   | Tests                                          | All            | `describe`, `it`, `expect`                  |

---

## 3. Configuration and startup

### 3.1 Environment variables

Settings come from environment variables, which the `pnpm` scripts read from `.env` in the repository root. `.env` is not committed; [.env.example](../.env.example) is the template. Every setting has a development default.

[config.ts](../apps/server/src/config.ts) checks them when a server process starts and refuses to start if one is invalid.

| Variable                                     | Default                                                | Meaning                                                              |
| -------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------- |
| `DATABASE_URL`                               | `postgres://vanguard:vanguard@localhost:5433/vanguard` | Development database                                                 |
| `TEST_DATABASE_URL`                          | same, ending in `/vanguard_test`                       | Database that the tests **wipe** on every run                        |
| `API_HOST`, `API_PORT`                       | `127.0.0.1`, `3000`                                    | Where the API listens                                                |
| `LOG_LEVEL`                                  | `info`                                                 | `debug` shows more, `warn` less                                      |
| `PASSWORD_SCHEME`                            | `plain`                                                | `plain` or `scrypt`, for _new_ passwords. Existing ones keep working |
| `COOKIE_SECURE`                              | `false`                                                | Set to `true` when served over HTTPS                                 |
| `WORLD_KEY`                                  | `alpha-world`                                          | Which world this server hosts                                        |
| `INITIAL_GAME_SPEED`                         | `1`                                                    | Clock speed of a _newly created_ world                               |
| `EVENT_POLL_INTERVAL_MS`                     | `2000`                                                 | How often the worker looks for due events                            |
| `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` | `admin`, `admin123`                                    | Account created by `pnpm db:seed`                                    |

> [!NOTE]
> `db:generate`, `db:studio` and the tests do not read `.env`. They use the defaults above unless you set the variable in your shell. This only matters if you change the database address.

**To add a setting:** add it to the schema in `config.ts` and to `.env.example`, then read it from `ctx.config`.

Settings about _the game_, such as costs, are not environment variables. They are [definitions](#42-definitions-game-content-is-data).

### 3.2 Configuration files

| File                                                              | Purpose                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------- |
| [package.json](../package.json)                                   | Root scripts and shared development tools                     |
| [pnpm-workspace.yaml](../pnpm-workspace.yaml)                     | Which folders are packages; exact versions only               |
| [docker-compose.yml](../docker-compose.yml)                       | The PostgreSQL container                                      |
| [docker/postgres/init/](../docker/postgres/init)                  | Creates the test database when the container is first created |
| [tsconfig.base.json](../tsconfig.base.json)                       | TypeScript settings that every package extends                |
| [eslint.config.js](../eslint.config.js)                           | Lint rules, including the architecture rules                  |
| [vitest.config.ts](../vitest.config.ts)                           | The `unit` and `integration` test projects                    |
| [packages/db/drizzle.config.ts](../packages/db/drizzle.config.ts) | Migration generator settings                                  |
| [apps/client/vite.config.ts](../apps/client/vite.config.ts)       | Client dev server, and the proxy to the API                   |
| [CLAUDE.md](../CLAUDE.md)                                         | Project rules, written for AI assistants but useful to anyone |

### 3.3 Commands

Run these from the repository root.

| Command                                        | What it does                                                |
| ---------------------------------------------- | ----------------------------------------------------------- |
| `pnpm dev`                                     | Runs the API, worker and client; reloads on change          |
| `pnpm test`                                    | Runs all tests once (needs the database container)          |
| `pnpm test:watch`                              | Reruns affected tests as you edit                           |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | Types / lint rules / formatting                             |
| `pnpm db:generate --name <change>`             | Creates a migration from your schema changes                |
| `pnpm db:migrate`                              | Applies new migrations                                      |
| `pnpm db:seed`                                 | Creates the admin account and imports the world, if missing |
| `pnpm db:studio`                               | Opens a database browser                                    |
| `pnpm ledger:verify`                           | Audits every balance against its history                    |
| `pnpm battle:sim "<army>" "<army>"`            | Fights two armies many times with the current numbers       |
| `pnpm world:import`                            | Imports a map into the database                             |
| `pnpm map:generate`                            | Regenerates the Alpha World map file                        |
| `pnpm assets:placeholder`                      | Regenerates placeholder art. |

To run a script of one package, use `--filter`:

```sh
pnpm --filter @vanguard/server dev
```

### 3.4 What happens at startup

**API server** ([api.ts](../apps/server/src/bootstrap/api.ts) → [app.ts](../apps/server/src/app.ts)):

1. Read and check the configuration.
2. Open a database connection pool.
3. Load and check all game definitions. A mistake stops the server with a message saying what is wrong.
4. `prepareGameData`: copy asset definitions into the database, and make sure the world has a clock, system accounts and a scheduled automatic collection.
5. Register error handling, authentication and all routes.
6. Attach Socket.IO and start listening for database notifications.
7. Listen on the port.

Steps 3 to 6 are in `buildApp()`, separate from listening on a port. That is how tests run the real server without a network.

**Worker** ([worker.ts](../apps/server/src/bootstrap/worker.ts)): does steps 1 to 4, then runs its [periodic tasks](#88-the-worker) until stopped.

**Client** ([main.tsx](../apps/client/src/main.tsx) → [App.tsx](../apps/client/src/App.tsx)):

1. Ask the server who is logged in (`GET /api/auth/me`). A `401` in the browser console here is normal; it means "nobody".
2. Show `AuthScreen` or `GameScreen`.
3. `GameScreen` loads the world and opens a socket. When `session.ready` arrives, it loads buildings and balances.
4. Phaser starts: `BootScene` loads the art, then `WorldScene` draws the map.

---

## 4. Key concepts

These seven ideas explain most of the code.

### 4.1 The server decides

The client shows the game and _asks_ for things. The server checks every request against its own data and gives the only answer that counts.

The client does run some engine rules, such as `validatePlacement`, to show instantly why a tile is unsuitable. That is a preview. Bypassing it gains nothing, because the server runs the same check again.

### 4.2 Definitions: game content is data

Terrain, resources and buildings are plain objects, not classes. This is the whole mine:

```ts
// apps/shared/src/definitions/buildings.ts
{
  id: 'mine',
  name: 'Mine',
  description: 'Extracts one mineral from the deposit it is built on.',
  placement: {
    terrain: ['hills', 'mountains', 'desert', 'grassland'],
    deposit: { resources: ['iron', 'copper', 'gold'], range: 0 },
  },
  construction: { cost: { wood: 60, iron: 20 }, durationMinutes: 120, freeFirst: false },
  production: { baseRatePerHour: { iron: 10, copper: 8, gold: 3 }, storageHours: 12 },
  effects: null,
  health: 100,
}
```

At startup `loadDefaultDefinitions()` checks them all and returns a **registry**, a set of maps to look things up in:

```ts
const mine = ctx.definitions.buildings.get('mine');
const iron = ctx.definitions.resources.get('iron');
const interval = ctx.definitions.config.autoCollectionIntervalMinutes;
```

The checks include references. A building that costs an unknown resource stops the server with `building "mine" references unknown resource "irn"`.

> [!IMPORTANT]
> Avoid `if (building.buildingType === 'capital')` in rules. Check what the definition _can do_ instead, for example `definition.effects?.protectionRadius`. New building types then work without code changes.

An `id` is permanent once used, because database rows refer to it. You can change a `name` freely.

### 4.3 Game time

Each world has a virtual clock that can run fast or be paused. **Every game rule uses game time.** The clock is not a counter that ticks. It is a starting point plus a speed:

```text
game time = anchor game time + (real time now − anchor real time) × speed
```

The calculation is `gameTimeAt` in [game-clock.ts](../packages/game-engine/src/clock/game-clock.ts). In a server service, get the current game time like this:

```ts
const now = await getGameTime(ctx, tx, world.id); // milliseconds
const completesAt = now + definition.construction.durationMinutes * MINUTE_MS;
```

Never call `Date.now()` in game code. ESLint rejects it in the engine and in the server's rule modules. If you need real time there, use `ctx.wallClock.now()`, which tests can control.

**Which columns are which?** `created_at`, `updated_at`, `processed_at` and `retry_at` hold real time. Every other timestamp on a game table holds game time. The player, session and world tables hold only real time.

In code, times are **milliseconds** (`number`). In the database they are timestamps, and in the API they are ISO strings.

### 4.4 The asset ledger

Everything of value is an **asset**, held in an **account**.

|           | Fungible                     | Unique                          |
| --------- | ---------------------------- | ------------------------------- |
| Example   | 60 wood                      | This particular mine            |
| Stored in | `asset_balances`, a quantity | `asset_instances`, one row each |

| Account type     | Belongs to                                                       |
| ---------------- | ---------------------------------------------------------------- |
| `PLAYER`         | A player: their central inventory                                |
| `BUILDING`       | A building: its local storage                                    |
| `SYSTEM`         | The game itself: `production`, `construction`, `grants`, `admin` |
| `ARMY`, `ESCROW` | Reserved for later milestones                                    |

**Assets are never created or destroyed; they only move.** Mined iron comes from the `production` account, and wood spent on a building goes to `construction`. Every movement is recorded as a **transaction** with **journal entries** that add up to zero. This is the real journal of building a mine:

```text
 transaction_type |   account    | asset | delta
------------------+--------------+-------+-------
 CONSTRUCTION     | docs_user    | wood  |   -60
 CONSTRUCTION     | construction | wood  |    60
 CONSTRUCTION     | docs_user    | iron  |   -20
 CONSTRUCTION     | construction | iron  |    20
 CONSTRUCTION     | construction | mine  |    -1
 CONSTRUCTION     | docs_user    | mine  |     1
```

To move assets, call `postTransaction`. This gives a player 100 wood:

```ts
await postTransaction(tx, {
  worldId: world.id,
  type: 'GRANT',
  actorPlayerId: null, // null: the game itself acted
  reference: { type: 'player', id: playerId },
  description: 'Reward for testing',
  gameTime: now,
  entries: transferEntries(
    await getSystemAccountId(tx, world.id, 'grants'), // from
    playerAccountId, // to
    { wood: 100 },
  ),
});
```

If an account does not hold enough, `postTransaction` throws `INSUFFICIENT_ASSETS` and the whole database transaction is undone. You do not need to check first.

> [!CAUTION]
> Only [ledger.ts](../apps/server/src/assets/ledger.ts) may write to the asset tables. Changing `asset_balances` directly makes the balance disagree with its history, which `pnpm ledger:verify` reports. The history tables are append-only: the database itself rejects updates and deletes.

### 4.5 Production is calculated, not simulated

Nothing ticks. A mine stores when it was last brought up to date, and its contents are worked out when somebody looks:

```text
Mine at 10 iron/hour, last updated 10:00, looked at 13:30  →  35 iron
```

`accrueProduction` in [production.ts](../packages/game-engine/src/economy/production.ts) does this for the server and the client alike. Three details matter:

- **Whole units only.** The part-finished unit is kept as _time_, so collecting often neither loses nor gains anything.
- **Full storage** discards the excess.
- **Looking does not write.** Only collecting changes the database.

This is why a thousand idle mines cost the server nothing.

### 4.6 Scheduled events

When something must happen at a certain game time, store a row in `scheduled_events`. The worker picks it up when it is due.

```ts
await scheduleEvent(tx, {
  worldId: world.id,
  type: 'BUILDING_CONSTRUCTION_COMPLETE',
  entityType: 'building',
  entityId: buildingId,
  dueGameTime: completesAt,
});
```

The worker looks up the handler for that type in [handlers.ts](../apps/server/src/scheduler/handlers.ts) and calls it. Two rules apply to handlers:

- **Use `event.dueGameTime` as "now".** The worker may be seconds late, or hours late after an outage. The result must be the same.
- **Do everything through the `tx` you are given.** The event is marked as done in the same transaction, so it either happens completely or is tried again.

A failing event is retried with growing delays, and set aside as `failed` after 5 attempts.

Because the worker can lag slightly, code should not wait for it. A building past its completion time already counts as active: use `statusAt(building, now)`, not the stored `status` column.

### 4.7 Transactions and locks

Two players, or one player with two tabs, can act at the same instant. The rules that keep this safe:

1. **One command, one database transaction.** Payment, the new building and its event all succeed or all fail.
2. **Lock what you are about to change.** `loadBuildings(tx, …, { lock: true })` makes a second request wait its turn.
3. **Always lock in the same order**, by id, so that two requests never wait for each other forever.
4. **Inside a transaction, use `tx`, never `ctx.db`.** `ctx.db` is a different connection. It cannot see your uncommitted changes, and it can deadlock.
5. **Read the game time after taking the lock**, because you may have waited.

---

## 5. Database

### 5.1 Setup and access

PostgreSQL 18 runs in Docker on port **5433**, not the usual 5432, so it does not clash with a local installation. The container holds two databases: `vanguard` for development and `vanguard_test`, which tests wipe.

```sh
docker compose up -d db      # start
docker compose stop db       # stop; data is kept
docker compose logs -f db    # logs
```

**Three ways to look inside:**

```sh
# A web interface
pnpm db:studio

# The SQL prompt
docker exec -it vanguard-db-1 psql -U vanguard -d vanguard

# A single query
docker exec vanguard-db-1 psql -U vanguard -d vanguard -c "select username, role from players"
```

Or connect any database tool to host `localhost`, port `5433`, with user, password and database all `vanguard`.

At the `psql` prompt, `\dt` lists tables, `\d buildings` describes one, `\x` toggles wide output and `\q` quits.

### 5.2 How the tables relate

```mermaid
erDiagram
    players ||--|| player_settings : has
    players ||--o{ sessions : "logs in with"
    players ||--o{ buildings : owns
    players ||--o{ asset_accounts : has
    worlds ||--|| game_clocks : has
    worlds ||--o{ world_tiles : contains
    worlds ||--o{ buildings : contains
    worlds ||--o{ scheduled_events : has
    world_tiles ||--o{ tile_resource_deposits : holds
    tile_resource_deposits |o--o{ buildings : "worked by"
    buildings ||--|| asset_instances : "is the asset"
    buildings ||--|| asset_accounts : "stores in"
    asset_definitions ||--o{ asset_instances : "type of"
    asset_definitions ||--o{ asset_balances : "type of"
    asset_accounts ||--o{ asset_balances : holds
    asset_accounts ||--o{ asset_instances : holds
    asset_transactions ||--o{ asset_journal_entries : "made of"
    asset_accounts ||--o{ asset_journal_entries : "affected by"
```

### 5.3 What each table is for

**Players** ([schema/players.ts](../packages/db/src/schema/players.ts))

| Table             | One row per | Key columns                                                                                 |
| ----------------- | ----------- | ------------------------------------------------------------------------------------------- |
| `players`         | Account     | `username` (unique, ignoring case), `password_hash`, `role` (`player` or `admin`), `status` |
| `player_settings` | Player      | `display_name`, `preferences`                                                               |
| `sessions`        | Login       | `id` (a hash of the cookie, never the cookie itself), `expires_at`                          |

**World** ([schema/world.ts](../packages/db/src/schema/world.ts), [schema/clock.ts](../packages/db/src/schema/clock.ts))

| Table                    | One row per       | Key columns                                                          |
| ------------------------ | ----------------- | -------------------------------------------------------------------- |
| `worlds`                 | Game world        | `key` (`alpha-world`), `width`, `height`                             |
| `world_tiles`            | Map tile          | `x`, `y`, `terrain_id`                                               |
| `tile_resource_deposits` | Deposit on a tile | `resource_id`, `abundance_grade_id`                                  |
| `game_clocks`            | World             | `anchor_real_time`, `anchor_game_time`, `speed_multiplier`, `paused` |

**Assets** ([schema/assets.ts](../packages/db/src/schema/assets.ts))

| Table                   | One row per                                             | Key columns                                                       |
| ----------------------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| `asset_definitions`     | Kind of asset. Copied from code at startup; do not edit | `id` (`iron`, `mine`), `asset_class`                              |
| `asset_accounts`        | Holder of assets                                        | `account_type`, `owner_player_id` or `system_key`                 |
| `asset_balances`        | Account and fungible asset                              | `quantity`, never negative                                        |
| `asset_instances`       | Unique asset                                            | `account_id`: who holds it now                                    |
| `asset_transactions`    | Movement                                                | `transaction_type`, `actor_player_id`, `description`, `game_time` |
| `asset_journal_entries` | Line of a movement                                      | `account_id`, `asset_definition_id`, `quantity_delta`             |

**Buildings and events** ([schema/buildings.ts](../packages/db/src/schema/buildings.ts), [schema/events.ts](../packages/db/src/schema/events.ts))

| Table              | One row per         | Key columns                                                                                                                            |
| ------------------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `buildings`        | Building            | `building_type`, `tile_x`, `tile_y`, `status`, `inventory_account_id`, `deposit_id`, `construction_completes_at`, `last_production_at` |
| `scheduled_events` | Thing due to happen | `event_type`, `entity_id`, `due_game_time`, `status`, `attempts`, `last_error`                                                         |

**Worth knowing:**

- `terrain_id`, `building_type` and similar columns hold **definition ids from code**. There is no `building_types` table.
- A building's owner appears twice: as the holder of its asset instance (the truth) and in `buildings.owner_player_id` (a copy that makes queries fast). Change both together.
- The database guards the important rules itself: balances cannot go below zero, and a tile or deposit cannot have two standing buildings.
- Destroyed buildings stay in the table with `status = 'destroyed'`. `loadBuildings` leaves them out for you.

### 5.4 The schema in code

Tables are defined in TypeScript, and row types come from them automatically:

```ts
// packages/db/src/schema/players.ts
export const playerSettings = pgTable('player_settings', {
  playerId: uuid('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull(),
  preferences: jsonb('preferences').$type<Record<string, unknown>>().notNull().default({}),
});

export type PlayerSettingsRow = typeof playerSettings.$inferSelect;
```

[client.ts](../packages/db/src/client.ts) defines the types you will see in function signatures:

| Type          | Meaning                                         |
| ------------- | ----------------------------------------------- |
| `Database`    | The main connection, `ctx.db`                   |
| `Transaction` | An open transaction, usually called `tx`        |
| `DbExecutor`  | Either one. Use it for functions that only read |

A function that takes a `Transaction` is telling you that it must be part of a larger change.

### 5.5 Querying with Drizzle

Drizzle reads like SQL. Save this as `tools/db-playground.ts` and run it with `pnpm exec tsx tools/db-playground.ts` (please do not commit it):

```ts
import { and, count, desc, eq } from 'drizzle-orm';
import { assetAccounts, assetBalances, buildings, createDatabase, players } from '@vanguard/db';

const { db, close } = createDatabase();

// Select with a filter
const mines = await db
  .select({ x: buildings.tileX, y: buildings.tileY, status: buildings.status })
  .from(buildings)
  .where(and(eq(buildings.buildingType, 'mine'), eq(buildings.status, 'active')));

// Join and aggregate
const perPlayer = await db
  .select({ username: players.username, buildings: count(buildings.id) })
  .from(players)
  .leftJoin(buildings, eq(buildings.ownerPlayerId, players.id))
  .groupBy(players.id)
  .orderBy(desc(count(buildings.id)));

// One player's balances
const balances = await db
  .select({ asset: assetBalances.assetDefinitionId, quantity: assetBalances.quantity })
  .from(assetBalances)
  .innerJoin(assetAccounts, eq(assetAccounts.id, assetBalances.accountId))
  .innerJoin(players, eq(players.id, assetAccounts.ownerPlayerId))
  .where(eq(players.username, 'admin'));

console.log({ mines, perPlayer, balances });
await close();
```

A query always returns an **array**. For a single row, take the first element and handle the case where it is missing:

```ts
const [player] = await db.select().from(players).where(eq(players.id, id));
if (!player) throw new AppError(404, 'PLAYER_NOT_FOUND', 'There is no such player.');
```

A transaction commits if the function finishes, and is undone if it throws:

```ts
await ctx.db.transaction(async (tx) => {
  const [building] = await loadBuildings(tx, eq(buildings.id, id), { lock: true });
  // ...use tx for everything in here
});
```

### 5.6 Migrations

A migration is a numbered SQL file in [packages/db/migrations/](../packages/db/migrations) that changes the database structure. To change a table:

1. Edit the schema in `packages/db/src/schema/`.
2. Generate the SQL, and **read the result**:

   ```sh
   pnpm db:generate --name add_territory_claims
   ```

3. Apply it with `pnpm db:migrate`. The test database is rebuilt from all migrations on every test run.
4. Commit the schema, the SQL file and the `meta/` folder together.

> [!IMPORTANT]
> Never edit a migration that has been applied. Create a new one.

The generator only knows about tables, columns and indexes. Other things, such as the append-only triggers in `0002_game_clock_and_assets.sql`, are added to the new file by hand before it is applied.

### 5.7 Useful SQL

Who owns what, and where?

```sql
select b.building_type, b.tile_x, b.tile_y, b.status, p.username,
       r.resource_id, r.abundance_grade_id
from buildings b
join players p on p.id = b.owner_player_id
left join tile_resource_deposits r on r.id = b.deposit_id
order by b.created_at;
```

What does each player have?

```sql
select p.username, ab.asset_definition_id as asset, ab.quantity
from asset_balances ab
join asset_accounts a on a.id = ab.account_id
join players p on p.id = a.owner_player_id
order by 1, 2;
```

What moved recently, line by line?

```sql
select t.id, t.transaction_type,
       coalesce(a.system_key, p.username, a.account_type::text) as account,
       e.asset_definition_id as asset, e.quantity_delta as delta
from asset_journal_entries e
join asset_transactions t on t.id = e.transaction_id
join asset_accounts a on a.id = e.account_id
left join players p on p.id = a.owner_player_id
order by e.id desc
limit 20;
```

What is scheduled, and has anything failed?

```sql
select event_type, status, due_game_time, attempts, left(last_error, 80) as error
from scheduled_events
order by due_game_time desc
limit 20;
```

How much has entered and left the economy? Negative numbers are resources created, positive ones are resources used up:

```sql
select a.system_key, e.asset_definition_id as asset, sum(e.quantity_delta) as net
from asset_journal_entries e
join asset_accounts a on a.id = e.account_id
where a.account_type = 'SYSTEM' and e.unique_asset_instance_id is null
group by 1, 2
order by 1, 2;
```

Make a player an administrator (they should reload the page afterwards):

```sql
update players set role = 'admin' where username = 'your_name';
```

### 5.8 Resetting the database

> [!CAUTION]
> This deletes **all** accounts, buildings and history, in the development and test databases.

```sh
docker compose down -v
docker compose up -d db
pnpm db:migrate
pnpm db:seed
```

If `db:migrate` cannot connect, the database is still starting. Wait a few seconds and try again.

---

## 6. Shared package (`apps/shared`)

Everything that the client and the server must agree on.

| Folder                                                | Contents                                                                   |
| ----------------------------------------------------- | -------------------------------------------------------------------------- |
| [definitions/](../apps/shared/src/definitions)        | Game content: terrain, resources, abundance grades, buildings, game config |
| [schemas/](../apps/shared/src/schemas)                | Zod schemas for definitions, requests and responses                        |
| [types/socket.ts](../apps/shared/src/types/socket.ts) | Names and contents of live events                                          |
| [constants/](../apps/shared/src/constants)            | Cookie name, session length, socket room names                             |

**The schema pattern.** Write a Zod schema once, and derive the TypeScript type from it:

```ts
export const collectAllRequestSchema = z.object({
  /** Only collect from buildings within this capital's collection radius. */
  capitalId: z.string().uuid().optional(),
});

export type CollectAllRequest = z.infer<typeof collectAllRequestSchema>;
```

The server uses the _schema_ to check incoming data. The client uses the _type_. They cannot disagree.

**Key shared types:**

| Type                 | What it is                                                       |
| -------------------- | ---------------------------------------------------------------- |
| `CurrentPlayer`      | The logged-in player: `id`, `username`, `displayName`, `role`    |
| `WorldSummary`       | The world's name, size and clock                                 |
| `WorldTilesResponse` | The map in compact form. `WorldMapData` in the client unpacks it |
| `ClockState`         | A reading of the game clock                                      |
| `PublicBuilding`     | What _anyone_ may see: type, owner, position, status, times      |
| `OwnedBuilding`      | What the _owner_ sees: adds the deposit, production and contents |
| `AssetBalances`      | Quantities by asset id, such as `{ wood: 440, iron: 180 }`       |
| `BuildingDefinition` | The rules of a building type                                     |

> [!WARNING]
> Keep private information out of `PublicBuilding`. It is sent to every player in the world.

---

## 7. Game engine (`packages/game-engine`)

The rules of the game as **pure functions**: data in, answer out. No database, no network, no clock. That makes them easy to test, and the client can use them too.

| Module                                                                         | Main exports                                                          | Purpose                                     |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------- |
| [definitions/registry.ts](../packages/game-engine/src/definitions/registry.ts) | `createDefinitionRegistry`, `DefinitionRegistry`                      | Check and index definitions                 |
| [definitions/defaults.ts](../packages/game-engine/src/definitions/defaults.ts) | `loadDefaultDefinitions`                                              | The registry for the real game content      |
| [clock/game-clock.ts](../packages/game-engine/src/clock/game-clock.ts)         | `gameTimeAt`, `adjustClock`, `nextOccurrence`, `MINUTE_MS`, `HOUR_MS` | Game time                                   |
| [assets/journal.ts](../packages/game-engine/src/assets/journal.ts)             | `transferEntries`, `instanceTransferEntries`, `validateJournal`       | Double-entry bookkeeping                    |
| [assets/definitions.ts](../packages/game-engine/src/assets/definitions.ts)     | `listAssetDefinitions`                                                | What counts as an asset                     |
| [economy/production.ts](../packages/game-engine/src/economy/production.ts)     | `productionProfile`, `accrueProduction`                               | Rates, storage and output                   |
| [buildings/placement.ts](../packages/game-engine/src/buildings/placement.ts)   | `validatePlacement`, `workableDeposits`                               | Where buildings may go                      |
| [buildings/range.ts](../packages/game-engine/src/buildings/range.ts)           | `isWithinRadius`, `isWithinSteps`                                     | Distance: a circle, or steps with diagonals |
| [world/](../packages/game-engine/src/world)                                    | `generateWorldMap`, `parseTiledMap`, `validateWorldMap`               | Creating and reading maps                   |

**Try it.** Save as `tools/playground.ts` and run `pnpm exec tsx tools/playground.ts`:

```ts
import {
  accrueProduction,
  HOUR_MS,
  loadDefaultDefinitions,
  productionProfile,
} from '@vanguard/game-engine';

const definitions = loadDefaultDefinitions();
const mine = definitions.buildings.get('mine')!;
const deposit = { resourceId: 'iron', abundanceGradeId: 'rich' };

const profile = productionProfile(definitions, mine, deposit)!;
console.log(profile);
// { assetId: 'iron', ratePerHour: 15, capacity: 180 }

const start = Date.parse('2030-01-01T10:00:00Z');
console.log(
  accrueProduction({ ...profile, stored: 0, lastProductionAt: start, now: start + 3.5 * HOUR_MS }),
);
// { produced: 52, lastProductionAt: 1893504480000 }
```

3.5 hours at 15 per hour is 52.5. The function returns 52 whole units and moves `lastProductionAt` to 13:28 rather than 13:30, which saves the half unit for next time.

**Does my code belong here?** If it answers a question about the _game_ ("may I build here?", "who wins this round?"), yes. If it loads, saves or sends something, it belongs in the server.

---

## 8. Server (`apps/server`)

### 8.1 Layout

Folders follow the parts of the game, not technical layers. Most contain a `routes.ts` (HTTP) and one or more services (the work).

```text
apps/server/src/
  bootstrap/        Entry points: api, worker, seed, import-world, verify-ledger
  app.ts            Puts the API server together
  config.ts         Environment variables
  context.ts        What services receive (GameContext, AppContext)
  api/              Error handling, health check
  authentication/   Accounts, passwords, sessions, login routes
  world/            Map queries, map import, world setup
  clock/            Reading and changing game time
  assets/           Ledger, accounts, balances, audit
  buildings/        Construction, collection, queries
  scheduler/        Timed events: storing, handling, processing
  realtime/         Publishing events, Socket.IO
  workers/          The worker's periodic tasks
  administration/   Admin routes
```

### 8.2 Context: how code gets its dependencies

There are no global variables. Services receive a **context** as their first argument:

```ts
// apps/server/src/context.ts
export interface GameContext {
  db: Database;
  definitions: DefinitionRegistry;
  /** Source of real time; injected so tests can step it. */
  wallClock: WallClock;
}

export interface AppContext extends GameContext {
  config: ServerConfig;
  events: EventEmitter<ServerEvents>;
}
```

`GameContext` is all that game logic needs, and both processes have it. `AppContext` adds what only the API server has.

### 8.3 Anatomy of a route

Routes do four things: check the login, check the input, call a service, return the result.

```ts
// apps/server/src/buildings/routes.ts
app.post('/api/buildings/:id/collect', async (request): Promise<CollectResponse> => {
  const { player } = requireAuth(request); // 401 if not logged in
  const { id } = parseInput(buildingIdParamsSchema, request.params); // 400 if invalid
  const { assets } = parseInput(collectRequestSchema, request.body ?? {});
  return collectFromBuilding(ctx, await currentWorld(), player.id, id, assets);
});
```

Use `requireAdmin(request)` for admin routes. Always take the player's id from `requireAuth`, **never from the request body**, or players could act as each other.

### 8.4 Errors

For anything the player could cause, throw an `AppError` with a status, a stable code and a readable message:

```ts
throw new AppError(409, 'BUILDING_NOT_READY', 'This building is still under construction.');
```

The client receives:

```json
{
  "error": { "code": "BUILDING_NOT_READY", "message": "This building is still under construction." }
}
```

Invalid input adds a message per field:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "The request is invalid.",
    "fields": { "username": "Username must be at least 3 characters" }
  }
}
```

Any other error is logged in full on the server, and the client gets a plain `500` without details.

| Status    | Use when                                                     |
| --------- | ------------------------------------------------------------ |
| 400       | The request makes no sense                                   |
| 401 / 403 | Not logged in / not allowed                                  |
| 404       | It does not exist, or belongs to someone else                |
| 409       | It makes sense, but the rules or the current state forbid it |

### 8.5 Service map

The functions you are most likely to call or change.

| File                                                                      | Function                                         | Does                                                                                                          |
| ------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| [world/service.ts](../apps/server/src/world/service.ts)                   | `getWorldByKey`                                  | Load the current world                                                                                        |
|                                                                           | `getWorldTiles`, `getTileDetail`                 | Read the map                                                                                                  |
| [world/state.ts](../apps/server/src/world/state.ts)                       | `initialiseWorldState`                           | Give a world its clock, system accounts and first collection event                                            |
| [world/import.ts](../apps/server/src/world/import.ts)                     | `importWorldMap`                                 | Write a map into the database                                                                                 |
| [clock/service.ts](../apps/server/src/clock/service.ts)                   | `getGameTime`                                    | Current game time in ms                                                                                       |
|                                                                           | `updateClock`                                    | Change speed or pause                                                                                         |
| [assets/accounts.ts](../apps/server/src/assets/accounts.ts)               | `ensurePlayerAccount`                            | The player's account. **The first call is when a player joins the world** and receives the starting resources |
|                                                                           | `getSystemAccountId`                             | A system account                                                                                              |
|                                                                           | `getBalances`, `getBalancesByAccount`            | Quantities held                                                                                               |
| [assets/ledger.ts](../apps/server/src/assets/ledger.ts)                   | `postTransaction`                                | Move assets                                                                                                   |
|                                                                           | `createUniqueAsset`                              | Create a one-of-a-kind asset                                                                                  |
| [assets/verify.ts](../apps/server/src/assets/verify.ts)                   | `verifyLedger`                                   | Audit everything                                                                                              |
| [buildings/records.ts](../apps/server/src/buildings/records.ts)           | `loadBuildings`                                  | Load standing buildings, optionally locked                                                                    |
|                                                                           | `statusAt`, `productionAt`                       | Status and output at a moment                                                                                 |
|                                                                           | `toPublicBuilding`, `toOwnedBuilding`            | Convert to API form                                                                                           |
| [buildings/construction.ts](../apps/server/src/buildings/construction.ts) | `constructBuilding`                              | Start building                                                                                                |
|                                                                           | `finishConstruction`                             | Complete it                                                                                                   |
| [buildings/collection.ts](../apps/server/src/buildings/collection.ts)     | `collectFromBuilding`, `collectFromAllBuildings` | Manual collection                                                                                             |
|                                                                           | `runAutoCollection`                              | Hourly collection by capitals                                                                                 |
| [scheduler/events.ts](../apps/server/src/scheduler/events.ts)             | `scheduleEvent`                                  | Store a future event                                                                                          |
| [scheduler/processor.ts](../apps/server/src/scheduler/processor.ts)       | `processDueEvents`                               | Run everything that is due                                                                                    |
| [realtime/publish.ts](../apps/server/src/realtime/publish.ts)             | `publishToPlayer`, `publishToWorld`              | Send a live event                                                                                             |

### 8.6 Walkthrough: building a mine

`POST /api/buildings` touches almost every part of the system. Follow it in [construction.ts](../apps/server/src/buildings/construction.ts).

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API server
    participant D as Database
    participant W as Worker

    C->>A: POST /api/buildings
    A->>D: BEGIN, lock the world row
    A->>D: read clock, tile, deposits, buildings
    Note over A: validatePlacement (engine)
    A->>D: ledger: pay the cost, receive the mine
    A->>D: insert building and completion event
    A->>D: NOTIFY building created
    A->>D: COMMIT
    A-->>C: 201 with building and balances
    D-->>A: notification
    A-->>C: world.building.created (all players)
    Note over W: two game hours later
    W->>D: claim the event, set the mine active
    D-->>A: notification
    A-->>C: world.building.completed
```

Why lock the _world_? Placement depends on neighbouring buildings, such as a rival's new capital. Handling one construction at a time in each world rules out surprises, and construction is rare enough for this not to matter.

### 8.7 Real-time events

Services do not use Socket.IO directly. They publish through the database:

```ts
await publishToPlayer(tx, playerId, 'player.notification', { message: 'Hello!' });
await publishToWorld(tx, worldId, 'world.building.created', toPublicBuilding(record, now));
```

This uses PostgreSQL's `NOTIFY`, for two reasons. The worker has no sockets of its own, and a notification is only sent if its transaction commits, so players never hear about something that was undone. The API server listens and passes each message to a Socket.IO **room**: `player:{id}` or `world:{id}`.

- Private information goes to `publishToPlayer` only.
- Messages must stay under about 8 KB. Send what changed, not everything.
- Live events are hints. A client that was offline misses them and reloads its state when it reconnects.

**To add an event,** add it to `ServerToClientEvents` in [socket.ts](../apps/shared/src/types/socket.ts), publish it, and handle it in the `switch` in [useGame.ts](../apps/client/src/state/useGame.ts).

### 8.8 The worker

[workers/tasks.ts](../apps/server/src/workers/tasks.ts) lists its jobs:

| Task                       | Every     | Does                                              |
| -------------------------- | --------- | ------------------------------------------------- |
| `process-scheduled-events` | 2 seconds | Runs due [scheduled events](#46-scheduled-events) |
| `purge-expired-sessions`   | 1 hour    | Deletes old logins                                |

Use a **scheduled event** for anything that happens at a moment in _game_ time. Use a **periodic task** only for housekeeping in real time.

If the worker is not running, buildings still appear finished (see `statusAt`), but there are no completion messages and no automatic collection.

### 8.9 Authentication

- Logging in creates a random token. The browser keeps it in the `vanguard_session` cookie, which JavaScript cannot read. The database stores only its hash.
- A hook in [authentication/routes.ts](../apps/server/src/authentication/routes.ts) looks up the session on every request and sets `request.auth`.
- Sockets use the same cookie.
- Sessions last 30 days and are extended by use. Logging out also closes that session's sockets.

---

## 9. API reference

Every route except register, login, logout and health needs a login. The formats are in [apps/shared/src/schemas/](../apps/shared/src/schemas), and the rules in [spec section 20](specification.md#20-api-specification).

### 9.1 Routes

| Method and path                             | Purpose                                        |
| ------------------------------------------- | ---------------------------------------------- |
| **Account**                                 |                                                |
| `POST /api/auth/register`                   | Create an account and log in                   |
| `POST /api/auth/login`                      | Log in                                         |
| `POST /api/auth/logout`                     | Log out                                        |
| `GET /api/auth/me`                          | Who am I?                                      |
| **World**                                   |                                                |
| `GET /api/world`                            | Name, size and clock                           |
| `GET /api/world/tiles?x&y&width&height`     | Terrain and deposits; the whole map by default |
| `GET /api/world/tiles/:x/:y`                | One tile, with its building                    |
| `GET /api/world/buildings?x&y&width&height` | All players' buildings, public details only    |
| **Buildings**                               |                                                |
| `GET /api/buildings`                        | My buildings                                   |
| `POST /api/buildings`                       | Build                                          |
| `GET /api/buildings/:id`                    | One building; full details only if it is mine  |
| `GET /api/buildings/:id/inventory`          | Contents right now                             |
| `POST /api/buildings/:id/collect`           | Collect everything, or the given `assets`      |
| `POST /api/buildings/collect-all`           | Collect everywhere, or near one `capitalId`    |
| **Assets**                                  |                                                |
| `GET /api/assets`                           | My balances and unique assets                  |
| `GET /api/assets/accounts/:id`              | One of my accounts                             |
| `GET /api/assets/transactions?cursor&limit` | My history, newest first                       |
| **Admin**                                   |                                                |
| `GET /api/admin/clock`                      | Read the clock                                 |
| `PUT /api/admin/clock`                      | Change `speedMultiplier` and/or `paused`       |
| `POST /api/admin/assets/adjust`             | Add or remove a player's resources             |
| **System**                                  |                                                |
| `GET /api/health`                           | Is the server up?                              |

### 9.2 Trying it out

**In the browser** is easiest. Log in to the game, open the developer tools (F12) and use the console:

```js
// Read something
await (await fetch('/api/buildings')).json();

// Do something
await (
  await fetch('/api/buildings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      buildingType: 'mine',
      x: 28,
      y: 6,
      deposit: { x: 28, y: 6, resourceId: 'iron' },
    }),
  })
).json();
```

**With curl** (Git Bash, macOS or Linux). The cookie file keeps you logged in:

```sh
API=http://127.0.0.1:3000
JSON='content-type: application/json'

curl -c cookies.txt -H "$JSON" -d '{"username":"admin","password":"admin123"}' $API/api/auth/login

curl -b cookies.txt $API/api/assets

# Speed up time (admin only)
curl -b cookies.txt -X PUT -H "$JSON" -d '{"speedMultiplier":600}' $API/api/admin/clock
```

**With PowerShell:**

```powershell
$api = 'http://127.0.0.1:3000'
$body = @{ username = 'admin'; password = 'admin123' } | ConvertTo-Json
Invoke-RestMethod "$api/api/auth/login" -Method Post -Body $body -ContentType 'application/json' -SessionVariable vg

Invoke-RestMethod "$api/api/world" -WebSession $vg | ConvertTo-Json
Invoke-RestMethod "$api/api/admin/clock" -Method Put -Body '{"speedMultiplier":600}' -ContentType 'application/json' -WebSession $vg
```

**Example: giving a player resources.** Copy the player's `id` from the `players` table:

```json
POST /api/admin/assets/adjust

{
  "playerId": "0ae1cd7c-e75b-4806-8473-b1ddca2a385f",
  "assets": { "wood": 1000, "gold": -10 },
  "reason": "Testing"
}
```

### 9.3 Live events

All go from server to client. The contents are defined in [socket.ts](../apps/shared/src/types/socket.ts).

| Event                      | Sent to        | When                        |
| -------------------------- | -------------- | --------------------------- |
| `session.ready`            | One connection | Right after connecting      |
| `player.assets.changed`    | One player     | Their balances changed      |
| `player.notification`      | One player     | A message to show           |
| `world.building.created`   | Everyone       | Someone started a building  |
| `world.building.completed` | Everyone       | Someone's building finished |
| `world.clock.changed`      | Everyone       | Speed or pause changed      |

---

## 10. Client (`apps/client`)

**React** draws everything around the map: menus, panels and forms. **Phaser** draws the map. React owns the data and all communication with the server.

### 10.1 Layout

```text
apps/client/src/
  main.tsx, App.tsx   Startup; chooses the login or game screen
  screens/            AuthScreen, GameScreen
  ui/                 Building blocks without game knowledge: Window, Card, Slot, Quantity, dragging, icons
  hud/                What is always there: top bar, sections, map buttons, overview, banner
  cards/              What is selected on the map: tile, building, army, convoy, battle
  windows/            The six sections and their tabs
  dialogs/            Moving units, and choosing an army for a target
  components/         Pieces with game knowledge that several of these share
  state/              Hooks that load and hold data
  api/                One function per server route
  sockets/            The live connection
  game/               Everything around the map
    scenes/           BootScene (loads art), WorldScene (draws)
    camera/           Panning and zooming
    map/              WorldMapData: the unpacked map
    bridge.ts         Connects React and Phaser
    definitions.ts    Names and rules, from the shared definitions
    format.ts         Durations, amounts and dates as text
  styles/             theme.css (colours, fonts), controls.css, layout.css (where things are), panels.css
```

| File                                                                | Shows                                                          |
| ------------------------------------------------------------------- | -------------------------------------------------------------- |
| [GameScreen.tsx](../apps/client/src/screens/GameScreen.tsx)         | The whole game screen. Start here                              |
| [SectionWindow.tsx](../apps/client/src/windows/SectionWindow.tsx)   | Which window and tab is open                                   |
| [SelectionCard.tsx](../apps/client/src/cards/SelectionCard.tsx)     | Which card belongs to what is selected                         |
| [BuildingCard.tsx](../apps/client/src/cards/BuildingCard.tsx)       | A building's progress, contents and orders                     |
| [BuildWindow.tsx](../apps/client/src/windows/BuildWindow.tsx)       | What can be built, and why not                                 |
| [ModeBanner.tsx](../apps/client/src/hud/ModeBanner.tsx)             | What the player is choosing on the map: a target, or a place   |
| [layout.css](../apps/client/src/styles/layout.css)                  | Where everything stands, on large screens and on phones        |

Why it is arranged like this is in [spec 17.18](specification.md#1718-interface-overhaul-2027-01-01).

### 10.2 State

There is no state library, only a few hooks:

| Hook                 | Provides                                                                       |
| -------------------- | ------------------------------------------------------------------------------ |
| `useAuth()`          | The logged-in player; `login`, `register`, `logout`                            |
| `useWorld()`         | The map (loaded once)                                                          |
| `useGame()`          | Balances, buildings, clock and messages, plus `build`, `collect`, `collectAll` |
| `useGameTime(clock)` | The current game time, updated about once a second                             |
| `useCommand()`       | `busy` and `error` for a button that calls the server                          |
| `usePlay()`          | What `useGame` returned, with the clock, the map and the player's id           |
| `useNow()`           | The current game time, for anything that counts down                           |
| `useAct()`           | Like `useCommand()`, but an error appears as a message at the edge             |
| `useUi()`            | Which section, selection, dialog or map mode is open, and functions to change it |

`useGame` is called once, in `GameScreen`. Components get it from `usePlay()`. It works like this:

```mermaid
flowchart LR
    U["Player clicks Build"] --> CMD["game.build()"]
    CMD -->|"POST"| S["Server"]
    S -->|"response"| ST["State in useGame"]
    S -->|"live events"| ST
    ST --> UI["React panels"]
    ST -->|"GameBridge"| MAP["Phaser map"]
```

A typical button:

```tsx
function CollectButton({ id }: { id: string }) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  return (
    <>
      <button type="button" className="btn" disabled={busy} onClick={() => run(() => game.collect(id))}>
        Collect
      </button>
      <Failure message={error} />
    </>
  );
}
```

The error text comes from the server's `AppError`, which is why those messages should be written for players.

Moving numbers, such as a filling mine, are calculated in the browser with the engine's own `accrueProduction`. See `contentsNow` in `game/contents.ts`.

### 10.3 The map (Phaser)

[WorldScene.ts](../apps/client/src/game/scenes/WorldScene.ts) draws in layers, lowest first:

| Layer                                  | Drawn by                    |
| -------------------------------------- | --------------------------- |
| Terrain                                | `createTerrain`             |
| Resource icons (only when asked for)   | `createResources`           |
| Capital circles                        | `drawRegions`               |
| Building sprites                       | `drawBuildings`             |
| Owner flags, progress bars             | `drawFlags`, `drawProgress` |
| Hovered and selected tile              | `drawBox`                   |

Phaser knows two coordinate systems. **Tile** coordinates are what the game uses. **World** coordinates are pixels on the map: tile × 32. Use `tileAt` and `tileCentre` to convert.

Lines that should look equally thick at every zoom level are divided by `camera.zoom`, so they must be redrawn in `onZoomChanged`.

### 10.4 GameBridge: connecting React and Phaser

React and Phaser never call each other. They exchange typed events through [bridge.ts](../apps/client/src/game/bridge.ts):

| Direction      | Events                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------- |
| Phaser → React | `tile.hovered`, `tile.selected`, `army.selected`, `order.aimed`, `order.targeted`, `place.chosen`, … |
| React → Phaser | `view.buildings`, `view.armies`, `view.mode`, `view.insets`, `view.select`, `view.focus`, … |

```ts
// React: move the map to a tile and select it
bridge.emit('view.select', { x: 28, y: 6 });

// Phaser: react to it
this.bridge.on('view.select', (tile) => {
  /* ... */
});
```

`view.mode` tells the map what a click means: selecting, giving an army an order, or placing a building.

Events that describe a _state_, such as `view.buildings`, are remembered and replayed to new listeners. It does not matter which side starts first. If you add one, list it in `STATE_EVENTS`.

### 10.5 Maps and art

**Art.** Sprites live on sheets in [public/assets/](../apps/client/public/assets), and `manifest.json` says which frame belongs to which definition:

```json
"buildings": {
  "image": "buildings/buildings.png",
  "frameWidth": 32,
  "frameHeight": 32,
  "frames": { "capital": 0, "mine": 1, "lumbermill": 2, "under_construction": 3 }
}
```

To replace art, swap the PNG and adjust the frame numbers. Tiles and buildings are 32×32 pixels, resource icons 16×16. Frames are counted from 0, left to right.

**Maps.** The world starts as a [Tiled](https://www.mapeditor.org/) file, [maps/alpha-world/alpha-world.tmj](../maps/alpha-world), which is imported into the database **once**. After that, the database is what counts. The rules for map files are in [spec 6.6](specification.md#66-map-authoring-generation-and-import-milestone-2).

To use a changed map, edit the file in Tiled and then:

```sh
pnpm world:import --replace
```

This is refused once anyone has played in the world, because it would delete their assets. In that case, [reset the database](#58-resetting-the-database).

---

## 11. Testing

| Kind        | Where                                      | Needs the database | Tests                                   |
| ----------- | ------------------------------------------ | ------------------ | --------------------------------------- |
| Unit        | Next to the code: `production.test.ts`     | No                 | Rules and calculations                  |
| Integration | [tests/integration/](../tests/integration) | Yes                | The real server against a real database |

```sh
pnpm test                                    # everything
pnpm exec vitest run --project unit          # fast: under a second
pnpm exec vitest run -t "starting grant"     # tests whose name matches
pnpm test:watch                              # rerun while editing
```

**Unit test.** Pure functions make these short:

```ts
import { expect, it } from 'vitest';
import { isWithinRadius } from './range';

it('measures a circle, not a square', () => {
  expect(isWithinRadius({ x: 0, y: 0 }, { x: 6, y: 0 }, 6)).toBe(true);
  expect(isWithinRadius({ x: 0, y: 0 }, { x: 6, y: 6 }, 6)).toBe(false);
});
```

**Integration test.** Helpers in [helpers/game.ts](../tests/integration/helpers/game.ts) provide players and a small map where every deposit is at a known place. You control the clock, so hours pass instantly:

```ts
const alice = await addPlayer(t, 'Alice');
await alice.mustBuild(mineAt(2, 0)); // 2 hours to build, then 10 iron/hour

t.clock.advanceHours(5);
await runWorker(t, worldId); // what the worker does on each tick

const [mine] = (await alice.buildings()).buildings;
expect(mine?.production?.available).toBe(30);
```

`economy.test.ts` also runs `verifyLedger` after every test. Do the same for anything that moves assets.

---

## 12. Tutorials

Each tutorial has been run against the code as described. Try them on a branch: `git switch -c my-experiment`.

### 12.1 Add a building type

_Changes: data and art. No code._

A **deep mine**: expensive, mountains only, twice the output.

**1.** Add it to `BUILDING_DEFINITIONS` in [buildings.ts](../apps/shared/src/definitions/buildings.ts):

```ts
{
  id: 'deep_mine',
  name: 'Deep mine',
  description: 'A costly shaft that extracts twice as fast as an ordinary mine.',
  placement: {
    terrain: ['mountains'],
    deposit: { resources: ['iron', 'copper', 'gold'], range: 0 },
  },
  construction: {
    cost: { wood: 200, iron: 100, copper: 50 },
    durationMinutes: 480,
    freeFirst: false,
  },
  production: { baseRatePerHour: { iron: 20, copper: 16, gold: 6 }, storageHours: 12 },
  effects: null,
  health: 150,
},
```

**2.** Give it a sprite in [manifest.json](../apps/client/public/assets/manifest.json). For now, borrow the mine's frame:

```json
"frames": { "capital": 0, "mine": 1, "deep_mine": 1, "lumbermill": 2, "under_construction": 3 }
```

**3.** Restart `pnpm dev`, and click a mountain tile with a deposit.

It now appears in the build menu and can be paid for, built, collected from and audited. Without step 2 it would still work, showing only its owner flag.

> [!NOTE]
> `pnpm assets:placeholder` will stop with an error until you add a drawing for `deep_mine` to `buildingPainters` in [generate-placeholder-assets.ts](../tools/generate-placeholder-assets.ts).

### 12.2 Add an endpoint

_Changes: shared, server, client, test._

Let players **change their display name**. The column already exists.

**1. Define the request** in [schemas/auth.ts](../apps/shared/src/schemas/auth.ts):

```ts
export const updateProfileRequestSchema = z.object({
  displayName: z.string().trim().min(3).max(24),
});

export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;
```

**2. Write the service** in [authentication/accounts.ts](../apps/server/src/authentication/accounts.ts):

```ts
/** Changes how a player's name appears to others. The username stays the same. */
export async function updateDisplayName(
  db: Database,
  playerId: string,
  displayName: string,
): Promise<void> {
  await db.update(playerSettings).set({ displayName }).where(eq(playerSettings.playerId, playerId));
}
```

**3. Add the route** in [authentication/routes.ts](../apps/server/src/authentication/routes.ts), and import the two new names:

```ts
app.put('/api/auth/profile', async (request) => {
  const { player } = requireAuth(request);
  const { displayName } = parseInput(updateProfileRequestSchema, request.body);
  await updateDisplayName(db, player.id, displayName);
  const body: AuthResponse = { player: { ...player, displayName } };
  return body;
});
```

**4. Add the client function** in [api/auth.ts](../apps/client/src/api/auth.ts), ready for a form to use:

```ts
export async function updateProfile(input: UpdateProfileRequest): Promise<CurrentPlayer> {
  return (await apiRequest<AuthResponse>('PUT', '/api/auth/profile', input)).player;
}
```

**5. Test it.** Create `tests/integration/profile.test.ts`:

```ts
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { addPlayer, GAME_WORLD_KEY, importGameWorld } from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.reset();
  await importGameWorld(t);
});

it('changes the display name', async () => {
  const alice = await addPlayer(t, 'Alice');
  const res = await alice.request('PUT', '/api/auth/profile', { displayName: 'Queen Alice' });
  expect(res.statusCode).toBe(200);
  expect((await alice.request('GET', '/api/auth/me')).json().player.displayName).toBe(
    'Queen Alice',
  );

  const tooShort = await alice.request('PUT', '/api/auth/profile', { displayName: 'A' });
  expect(tooShort.statusCode).toBe(400);
});
```

A new `routes.ts` file would also have to be registered in [app.ts](../apps/server/src/app.ts).

### 12.3 Add a timed event

_Changes: server._

A **welcome bonus**: 100 wood, one game day after joining.

**1. Name the event** in [scheduler/events.ts](../apps/server/src/scheduler/events.ts), and allow it to refer to a player:

```ts
export type ScheduledEventType =
  'BUILDING_CONSTRUCTION_COMPLETE' | 'AUTO_COLLECTION' | 'WELCOME_BONUS';

// in NewScheduledEvent:
entityType: 'building' | 'world' | 'player';
```

[processor.ts](../apps/server/src/scheduler/processor.ts) repeats the old list of entity types in a cast. Change that cast to `as NewScheduledEvent['entityType']`, and import `NewScheduledEvent`.

**2. Write the handler** in a new file, `apps/server/src/assets/welcome-bonus.ts`:

```ts
import type { Transaction } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import type { DueEvent } from '../scheduler/handlers';
import { findPlayerAccountId, getBalances, getSystemAccountId } from './accounts';
import { postTransaction } from './ledger';

/** Handler for WELCOME_BONUS: extra wood one game day after joining. */
export async function payWelcomeBonus(
  _ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const accountId = await findPlayerAccountId(tx, event.worldId, event.entityId);
  if (!accountId) return;

  await postTransaction(tx, {
    worldId: event.worldId,
    type: 'GRANT',
    actorPlayerId: null, // the game itself acted
    reference: { type: 'player', id: event.entityId },
    description: 'Welcome bonus',
    gameTime: event.dueGameTime, // the due time, not the current time
    entries: transferEntries(await getSystemAccountId(tx, event.worldId, 'grants'), accountId, {
      wood: 100,
    }),
  });
  await publishToPlayer(tx, event.entityId, 'player.assets.changed', {
    balances: await getBalances(tx, accountId),
  });
}
```

**3. Register it** in [scheduler/handlers.ts](../apps/server/src/scheduler/handlers.ts). TypeScript reports an error until you do:

```ts
WELCOME_BONUS: { handle: payWelcomeBonus },
```

**4. Schedule it** in `ensurePlayerAccount` in [assets/accounts.ts](../apps/server/src/assets/accounts.ts), just before the starting grant is posted. Import `HOUR_MS` and `scheduleEvent`:

```ts
const now = await getGameTime(ctx, tx, world.id);
await scheduleEvent(tx, {
  worldId: world.id,
  type: 'WELCOME_BONUS',
  entityType: 'player',
  entityId: playerId,
  dueGameTime: now + 24 * HOUR_MS,
});
```

**5. Test it**, with the same setup as the previous tutorial, plus `runWorker` and the `worldId` that `importGameWorld` returns:

```ts
it('pays the welcome bonus after one game day', async () => {
  const alice = await addPlayer(t, 'Alice');
  expect((await alice.balances()).wood).toBe(500); // joining pays the starting grant

  t.clock.advanceHours(23);
  await runWorker(t, worldId);
  expect((await alice.balances()).wood).toBe(500);

  t.clock.advanceHours(1);
  await runWorker(t, worldId);
  expect((await alice.balances()).wood).toBe(600);
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});
```

> [!NOTE]
> One existing test, _"rolls back and retries a failing event…"_, will now fail. It lists exactly which events are pending, and there is a new one. That is the test suite doing its job: update the expected list.

For an event that **repeats**, add `repeatEvery` to its handler entry (see `AUTO_COLLECTION`) and schedule the first one in `initialiseWorldState`.

### 12.4 Add a table

_Changes: db._

**Territory claims**, which the spec describes ([6.4](specification.md#64-territory)) but nobody has built yet.

**1.** Add the table to [schema/world.ts](../packages/db/src/schema/world.ts), importing `players` from `./players`:

```ts
/** Declared territory (spec 6.4). Informational: several players may claim one tile. */
export const territoryClaims = pgTable(
  'territory_claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    tileId: bigint('tile_id', { mode: 'number' })
      .notNull()
      .references(() => worldTiles.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('territory_claims_player_tile_unique').on(t.playerId, t.tileId)],
);
```

A table in a new file must also be exported from [schema/index.ts](../packages/db/src/schema/index.ts).

**2.** Generate the migration, read it, and apply it:

```sh
pnpm db:generate --name add_territory_claims
pnpm db:migrate
```

You can now `import { territoryClaims } from '@vanguard/db'` in a service, and continue as in [12.2](#122-add-an-endpoint).

---

## 13. Debugging and troubleshooting

### 13.1 Finding out what happened

| Question                                         | Where to look                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------- |
| Did the request arrive, and what was the answer? | The browser's Network tab, or the server's terminal output                      |
| Why did the server fail?                         | The terminal running `pnpm dev`. Look for `Unhandled error`                     |
| Did the timed event run?                         | `scheduled_events`, columns `status` and `last_error` ([query](#57-useful-sql)) |
| Where did these resources come from?             | The Economy panel, or the journal query in [5.7](#57-useful-sql)                |
| Do all balances add up?                          | `pnpm ledger:verify`                                                            |

**Watching live events.** Save as `tools/watch-events.ts` and run `pnpm exec tsx tools/watch-events.ts admin admin123`:

```ts
import { io } from 'socket.io-client';

const api = process.env.API_URL ?? 'http://127.0.0.1:3000';
const [username = 'admin', password = 'admin123'] = process.argv.slice(2);

const login = await fetch(`${api}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username, password }),
});
const cookie = login.headers.getSetCookie()[0]?.split(';')[0] ?? '';

const socket = io(api, { extraHeaders: { cookie } });
socket.onAny((event, payload) => console.log(event, JSON.stringify(payload)));
socket.on('connect_error', (error) => console.error('Refused:', error.message));
```

**Sending one from SQL.** Because events travel through the database, you can send one yourself. A message pops up in that player's browser:

```sql
select pg_notify('vanguard_realtime', json_build_object(
  'room', 'player:' || id,
  'event', 'player.notification',
  'payload', json_build_object('message', 'Hello from SQL')
)::text)
from players where username = 'admin';
```

### 13.2 Common problems

| Symptom                                                  | Cause and solution                                                                                          |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ECONNREFUSED` on port 5433                              | The database is not running. Start Docker Desktop, then `docker compose up -d db`                           |
| `relation "…" does not exist`                            | Migrations are missing: `pnpm db:migrate`                                                                   |
| `World "alpha-world" has not been imported`              | `pnpm db:seed`                                                                                              |
| `Invalid game definitions: …`                            | A mistake in a definition file. The message names it                                                        |
| `Invalid server configuration: …`                        | A bad value in `.env`                                                                                       |
| `EADDRINUSE`, or port 5173 in use                        | Another copy is still running. Close it                                                                     |
| Buildings finish, but nothing is collected automatically | The worker is not running, the game is paused, or no capital is in range                                    |
| `Use getGameTime() for rules` from ESLint                | You used the real clock in game code. See [4.3](#43-game-time)                                              |
| `The asset ledger is append-only`                        | You tried to change history. Post a correcting transaction instead                                          |
| A `401` in the console on the login page                 | Normal: the client is asking whether you are logged in                                                      |
| The game date is in the future                           | Normal after speeding up time. The clock never goes back; [reset](#58-resetting-the-database) to start over |

---

## 14. Conventions and checklist

**Code style**

- Prettier formats; ESLint checks. Do not format by hand.
- Import types with `import type`.
- Definition ids are `snake_case`. Error codes and event types are `UPPER_SNAKE_CASE`. Live events are `dotted.lower.case`.
- Comments explain _why_, and often name a spec section, such as `(spec 9.5)`.
- Array access may be `undefined` (`noUncheckedIndexedAccess` is on), so handle that case.

**Before you commit**

- [ ] `pnpm typecheck`, `pnpm lint` and `pnpm test` pass
- [ ] Rules are in the game engine and have unit tests
- [ ] New numbers are in definitions, not in code
- [ ] Asset movements go through `postTransaction`, and `pnpm ledger:verify` is clean
- [ ] Rules use game time
- [ ] Private data goes only to its owner
- [ ] Schema changes come with a migration
- [ ] Rule, table or API changes are in the [specification](specification.md), with a row in its edit log (section 30)

---

## 15. Glossary

| Term                  | Meaning                                                          |
| --------------------- | ---------------------------------------------------------------- |
| **Abundance grade**   | Quality of a deposit, from poor (×0.5) to exceptional (×2)       |
| **Account**           | A place that holds assets: a player, a building or the system    |
| **Asset**             | Anything that can be owned                                       |
| **Bridge**            | The event channel between React and Phaser                       |
| **Capital**           | A building that protects land and collects from nearby buildings |
| **Context** (`ctx`)   | The dependencies passed to every service                         |
| **Definition**        | A plain object describing a kind of thing, such as "mine"        |
| **Deposit**           | A resource on a map tile. Serves one building at a time          |
| **Founding**          | Placing the free first capital                                   |
| **Fungible / unique** | Interchangeable, like wood / one of a kind, like a building      |
| **Game time**         | The world's virtual time. Everything in the rules uses it        |
| **Handler**           | The function that carries out a scheduled event                  |
| **Journal**           | The permanent record of every asset movement                     |
| **Ledger**            | The journal, together with the code that maintains it            |
| **Migration**         | A numbered SQL file that changes the database structure          |
| **Registry**          | All definitions, checked and ready to look up                    |
| **Room**              | A group of socket connections that receive the same events       |
| **System account**    | Where assets come from and go to when players gain or spend them |
| **Wall clock**        | Real time, as opposed to game time                               |
| **Worker**            | The background process that runs timed events                    |
