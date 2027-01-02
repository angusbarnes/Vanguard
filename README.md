# Vanguard

_Codename for a persistent, multiplayer, browser-based strategy game. The first world is "Alpha World"._

Players share one persistent world where they build an economy on geographic resources, manufacture and trade assets, and fight slow, strategic battles that resolve whether or not anyone is online. There is no victory condition.

**Documentation:** [docs/README.md](docs/README.md) is the index. In short: [how to play](docs/gameplay/README.md), [how to configure and mod it](docs/configuration/README.md), [how it works](docs/architecture/README.md), and [the economy](docs/economy.md).

**Where it is heading:** the [transition plan](docs/architecture-review.md#6-transition-plan) explains the move to a real-time world, why, and in which stages.

## Stack

TypeScript throughout · React + Phaser 4 + Vite (client) · Fastify 5 + Socket.IO (server) · PostgreSQL 18 + Drizzle ORM · Zod · Vitest · pnpm workspaces · Docker Compose.

## Repository layout

```text
apps/
  client/        React UI + Phaser rendering (Vite)
  server/        Fastify API, Socket.IO, background tasks, seed scripts
  shared/        Data definitions, Zod schemas, shared types and constants
packages/
  game-engine/   Pure game rules (no UI, HTTP or database code)
  db/            Drizzle schema, migrations and database client
maps/
  alpha-world/   Tiled source map + tileset (imported into the database)
tools/           Placeholder-art and map generation scripts
tests/
  integration/   Tests against a real PostgreSQL test database
docs/            Gameplay, configuration, architecture, economy; backlog, plans, archive
```

## Getting started

Prerequisites: Node.js 26, pnpm, and Docker Desktop (for PostgreSQL).

```sh
pnpm install
cp .env.example .env        # development defaults; edit if needed
docker compose up -d db     # PostgreSQL on localhost:5433
pnpm db:migrate             # apply migrations
pnpm db:seed                # create the admin account (admin / admin123) and import Alpha World
pnpm dev                    # server :3000, client :5173
```

Open http://localhost:5173 and register a player, or log in as the seeded admin.

Select a tile to found your free capital, then build mines and lumbermills on nearby deposits. The admin account can speed up game time from the top bar, so you do not have to wait hours for buildings. A university, factory and barracks open up research, manufacturing and recruitment. Select a barracks with soldiers to send them out as an army, then right-click the map to give it a destination. Armies of different players fight when they come within 2 tiles of each other; select the battle to follow it or join in.

> **Development only:** passwords are currently stored unhashed (`PASSWORD_SCHEME=plain`), at the project owner's request. Set `PASSWORD_SCHEME=scrypt` before any public deployment. See [before others can reach the server](docs/configuration/server.md#before-others-can-reach-the-server).

## Commands

| Command                            | Purpose                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm dev`                         | Run the server and client with reload. Only one server can run a world        |
| `pnpm test`                        | Unit and integration tests (integration needs the db container)               |
| `pnpm typecheck`                   | Type-check every package                                                      |
| `pnpm lint`                        | ESLint (includes game-engine architecture rules)                              |
| `pnpm format`                      | Prettier                                                                      |
| `pnpm db:generate --name <change>` | Generate a migration from schema changes                                      |
| `pnpm db:migrate`                  | Apply migrations                                                              |
| `pnpm db:seed`                     | Create the first admin account                                                |
| `pnpm db:studio`                   | Browse the database with Drizzle Studio                                       |
| `pnpm reset`                       | Delete all progress and start over. `--new-map` or `--seed <s>` for a new map |
| `pnpm world:import [--replace]`    | Import maps/<key>/<key>.tmj into the database                                 |
| `pnpm ledger:verify`               | Check all balances and owners against the ledger journal                      |
| `pnpm world:verify`                | Have the running server compare its memory with the database                  |
| `pnpm map:generate`                | Regenerate the Alpha World Tiled map (deterministic)                          |
| `pnpm assets:placeholder`          | Regenerate placeholder art                                                    |

## Architecture rules (short version)

- The server is authoritative; the client only presents and submits commands.
- All game rules live in `packages/game-engine` and use game-clock time, never `Date.now()`.
- All asset movement goes through the ledger (transactions + journal entries).
- Buildings, units, terrain and recipes are data definitions, not classes.
