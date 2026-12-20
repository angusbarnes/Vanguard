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
- Rules use game-clock time, never Date.now().
- All asset movement goes through the ledger (transactions + journal entries).
- Buildings, units, terrain and recipes are data-driven definitions, not classes.

## Documentation
Explain all key decisions and architectural choices. For fundamental algorithms, game mechanics, architectural decisions and systems, update the docs/specification.md in relevant sections. This will become our design manual / game design bible / key systems documentation.
Also add a row to the spec's edit log (section 30) for every spec change; record open questions in 30.1.

## MVP reliability stance
Use DB transactions and row locks for transfers. Aim for "unlikely loss or
duplication". No stress tests or idempotency hardening for the MVP.

## Commands
pnpm dev | pnpm test | pnpm typecheck | pnpm lint | pnpm db:migrate | pnpm db:seed | docker compose up -d db
- New migration: `pnpm db:generate --name <change>` (never edit an applied migration).
- Postgres runs on host port 5433 (dev db `vanguard`, test db `vanguard_test`).
- pnpm is in %LOCALAPPDATA%\pnpm\bin; prepend it to PATH in Bash if `pnpm` is not found.
- For the preview pane, use the `vanguard-api` + `vanguard-client` launch configs
  (`pnpm dev` stalls Vite under the preview harness, though it works in a terminal).

## Workflow
- One milestone at a time; ask before starting the next (unless explicitly instructed to complete multiple).
- Plan first for anything touching the ledger, clock, or battles.
- Run typecheck and tests before calling anything done. Commit per logical step.
- Update "Current status" when a milestone completes.

## Art conventions
(To be decided: tile size, naming, manifest format.)

## Current status
Milestone 1 (project foundation) complete, 2026-12-20. Next: Milestone 2 (world map).
Before Milestone 3, resolve the open question in spec 30.1 (auto collection depends on capitals from M7).
Passwords are stored plain text for development (PASSWORD_SCHEME=plain); switch to scrypt before any public deployment.