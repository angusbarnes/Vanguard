# Alpha World: persistent multiplayer strategy game (MVP, 16 players)

## Spec
Full spec is docs/specification.md. Read the relevant section before each task;
don't load the whole file. Individual sections can be referred to as needed.

## Stack
TypeScript throughout. Client: React + Phaser + Vite. Server: Fastify + Socket.IO.
PostgreSQL + Drizzle, Zod validation, Docker Compose.

## Architecture rules
- Modular monolith: apps/client, apps/server, apps/shared, packages/game-engine, packages/db.
  Package names are @vanguard/* (project codename: Vanguard).
- game-engine holds all game rules and must not import Phaser, React or HTTP code.
- Server is authoritative; the client never decides validity.
- One process changes the world, one turn at a time (spec 4.3). Commands use `runInWorld`, other changes to the world `inTurn`, pages `readWorld`, and never one inside another. Publish live events only inside those or `transact`.
- The world is in memory (spec 4.4). Read it with `memoryOf` or the loaders; change it with `addRow` and `changeRow`, which the turn saves together at its end. Before a statement that reads or refers to what the turn changed, call `saveChanges(tx)`. Its rows are frozen: copy before calculating on one. A timer with `isRoutine` works in memory alone and is saved up to 5 s later, so it must give the same result when it happens again after a crash: no chance, no wall clock.
- Clients only know the area they look at (spec 21.1). Whatever changes a building, army, convoy or battle calls `publishChange` or `publishBattle`; who is told is decided in apps/server/src/visibility. Client code that needs the whole world needs a request of its own.
- Rules never use Date.now(). Every timer follows the game clock or the real clock, chosen on purpose (spec 5.6).
- All asset movement goes through `postTransaction` and balances. The journal keeps coins, trophies and buildings; of goods and units there are daily totals, and events for 30 days (spec 9.5).
- Buildings, units, terrain and recipes are data-driven definitions, not classes.
- When adding new features or mechanics, always be as data-driven and adaptable as possible. We are aiming for highly compossable gameplay elements. Allow capabilities or conditions to be attached / configured abitrarily on building definitions, research outcomes or production bonues will be a huge win for extensibility

## Documentation
Explain all key decisions and architectural choices. For fundamental algorithms, game mechanics, architectural decisions and systems, update the docs/specification.md in relevant sections. This will become our design manual / game design bible / key systems documentation.
Also add a row to the spec's edit log (section 30) for every spec change; record open questions in 30.1.
An action register is maintained in backlog.md. Please update docs/backlog.md with any deferred choice or future changes/ideas to implement. Remove items as completed, git tracks history so no need to leave a note.
Notes in docs/archive are considered out-dated and no longer source of truth. They may still be helpful if necessary to investigate changes introduced in old milestones (references at points in the spec), but it is recommended to avoid them until relevant (if ever)

## MVP reliability stance
Use DB transactions for transfers; the queue of the world replaces row locks. Aim for "unlikely loss or
duplication". No stress tests or idempotency hardening for the MVP.

## Commands
pnpm dev | pnpm test | pnpm typecheck | pnpm lint | pnpm db:migrate | pnpm db:seed | docker compose up -d db
- `pnpm ledger:verify` audits coins and ownership against the journal, and all goods against their totals.
- `pnpm world:verify` has the running server compare its memory with the database. Stop the server before editing the tables of the world by hand.
- `tsx tools/replay-world.ts <file>` plays a copy of a world on, with orders chosen by lot. Two versions of the code must write the same file if only the structure changed (spec 24.3).
- `pnpm battle:sim "infantry=100" "cavalry=60"` fights two armies many times with the current definitions (see tools/battle-sim.ts for options).
- `pnpm reset [--new-map | --seed <s>] [--yes]` deletes ALL local progress and starts over. Only run it when the owner asks.
- New migration: `pnpm db:generate --name <change>` (never edit an applied migration).
- World: `pnpm map:generate` (writes maps/alpha-world/*.tmj), `pnpm world:import [--replace]`; db:seed imports it if missing. Both refuse while a server runs.
- Postgres runs on host port 5433 (dev db `vanguard`, test db `vanguard_test`).
- pnpm is in %LOCALAPPDATA%\pnpm\bin; prepend it to PATH in Bash if `pnpm` is not found.
- For the preview pane, use the `vanguard-api` + `vanguard-client` launch configs
  (`pnpm dev` stalls Vite under the preview harness, though it works in a terminal).

## Workflow
- Work goes goal by goal, as the owner prompts. There are no milestones; do not start unasked work.
- Plan first for anything touching the ledger, clock, or battles.
- Run typecheck and tests before calling anything done. Commit per logical step.
- Update "Current status" when a goal changes what it says.
- Tests cover mechanics, not content. Adding or re-pricing a definition that fits the schema must not break a test: never assert the full list of buildings, units or research, and read costs and rates from the definitions.
- Check the last few git commit messages to see any changes made where you were not a co-author
- Once your work has been completed, if all tests are passing and there are no merge conflicts or conflicts with uncommited or staged changes, please merge into main branch (if not already working on main)

## Art conventions
Provisional (spec 17.6): 32x32 tiles, 16x16 resource icons, one spritesheet per category in
apps/client/public/assets/, ids mapped to frames by assets/manifest.json. Placeholder art comes from
`pnpm assets:placeholder`. Presentation data stays in the client, never in shared definitions.

## Current status
The MVP is reached (owner's decision, 2027-01-01). Milestones 1 to 8 are complete and the remaining roadmap is dropped.
Transition plan stages 0 (groundwork), 1 (map in chunks, levels of detail; spec 6.7, 17.2), 2 (money and banks; spec 9.8) and 3 (market prices; spec 10.6) are complete, 2027-01-01. Stage 4 (world process) is complete: one process with a queue (spec 4.3), the world in memory (4.4), timers from the world (19.2), sending by area (21.1). Stage 5 (economy inside the simulation) is complete: goods outside the journal (9.5), routine work saved every 5 s (4.4), the rules in the engine (4.2), the cap and the keep (8.13). Stage 6 (storage and logistics) is complete, 2027-01-02: links to stores (8.14), convoy schedules (8.15), escorts (8.10), item limits (8.9), the recovery centre (8.16). Stage 7 (military, paths and fog of war) is next; start it only when the owner asks. Its path finding is done (2027-01-02, spec 12.8): convoys and armies go round water and mountains, legs turn at `via` points, terrain `blocks` movement classes, encounters are still predicted. The engine takes `route` and `march` finders and goes straight without them.
Goods go by themselves only to a store that `deliveryStores` finds: the chosen one, or warehouses nearby that collect. Capitals do not collect (spec 8.3, 8.4).
Capitals and connected outposts hold land (spec 6.4), and nobody else can build there. It is derived from the buildings and never saved: ask `loadLand` (apps/server/src/territory/service.ts). Clients get it with `area.changed`.
A store that is destroyed or changes hands must go through `forgetStore` (apps/server/src/logistics/links.ts), which ends its links and schedules.
A building that is destroyed, changes hands or is taken down must also go through `endTradeOrders` (apps/server/src/trade/orders.ts; spec 10.7).
Cancelling and taking down buildings, trade orders, buying missing materials, the research queue and the market tax are complete, 2027-01-02 (spec 7.8, 8.8, 9.9, 10.6, 10.7, 11.1).
Nothing is scheduled: a timer is read from the world, and its handler must change what it was read from (spec 19.2).
Coins are in bank accounts, never in a store: pay and receive them with `payOut` and `deposit` in apps/server/src/bank/accounts.ts.
The main inventory takes at most 20,000 of each item (spec 8.13). Whatever brings goods to a player asks `loadMainRoom` or `requireRoom` first; what was taken from others goes through `storeLoot`.
Construction, repairs and research are paid with `payForOrder` (apps/server/src/logistics/sources.ts), which follows the player's choice of store and account (spec 8.8).
Market prices step in real time in a task of the server (`advanceMarket`). Keep every spread above `maxStepPercent`, or trading back and forth pays.
Architecture findings and the staged transition plan (section 6): docs/architecture-review.md.
The logistics and commerce overhaul (warehouses, convoys, trading posts, market, crops and animals; spec 8.7 to 8.10, 9.7, 10.6) is complete, 2026-12-31.
Ten buildings with general abilities (auras, upkeep, tolls, recovery, sight, exhibits, limits; docs/archive/wonders-plan.md, spec 7.6, 7.7, 8.11, 8.12, 12.7, 14.13) are complete, 2026-12-31.
The interface was redesigned (docs/ui-plan.md, spec 17.18), 2027-01-01. New screens use the pieces in apps/client/src/ui, and must work at 375 px: check phone and desktop.
A change that ends or restarts an aura in the database must call `closeSurroundings` first (spec 7.6).
Changes are listed in the spec's edit log (section 30).
Mechanics matter more than balance for now: keep numbers in the definitions, and do not spend time tuning them.
Open questions are tracked in spec 30.1. Anything postponed beyond the MVP goes in docs/backlog.md, the long-term register.
Passwords are stored plain text for development (PASSWORD_SCHEME=plain); switch to scrypt before any public deployment.
