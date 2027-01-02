# Tests, checks and operation

## Tests

| Kind        | Where                       | Needs                     | For                                                          |
| ----------- | --------------------------- | ------------------------- | ------------------------------------------------------------ |
| Unit        | `*.test.ts` beside the code | nothing                   | Rules in the engine, calculations of client and server       |
| Integration | `tests/integration`         | `docker compose up -d db` | Commands, timers, saving and events, against a real database |

`pnpm test` runs both, `pnpm test --project unit` only the first. Also run `pnpm typecheck` and `pnpm lint` before a commit.

- `createTestApp` starts a server with a clock that the test moves. **After every turn it compares memory and database**, so forgetting `changeRow` or `remember` fails at
  once.
- Use `t.edit` to change tables directly in a test, as it also refreshes the memory.
- **Test mechanics, not content.** Read costs and rates from the definitions. Adding a building or changing a price must not break a test.

What must always be true:

- No balance is negative. Entries of a transaction add up to zero.
- Coins and ownership follow from the journal, and goods from their totals.
- A building, trophy or unit has one owner and is in one place.
- The result does not depend on how often or how late timers are processed.
- Memory and database are equal after a save.

## Checks on a real world

- `pnpm ledger:verify`: balances against journal and totals.
- `pnpm world:verify`: the memory of the running server against the database. It signs in as the admin from the environment (`SEED_ADMIN_…`).

### Replay

`tsx tools/replay-world.ts <file> [--hours 72] [--seed <s>] [--crash]` plays a **copy** of a world on, with orders chosen by lot, and writes down what happened. Two versions of the code
must write the same file if only the structure was to change. Its `DATABASE_URL` has to name a database with "replay" in its name, which protects the real one. `--crash`
throws the memory away now and then, and the result must be the same.

## Performance

Measured on a world with 841 buildings: collecting everything takes about 20 ms, and an hour of all timers about 90 ms. So one process has a lot of room. To keep it:

- Read from memory with an index, and not by going through everything for each item.
- Save rows together. Large JSON is cut into statements of at most 14,000 characters, because PostgreSQL gets slow above 16 KB.
- Do slow work outside of turns.

## Errors

Refusals are `AppError`s with HTTP status, a stable **code** and a message for players. The client reacts to codes, never to texts. Anything else is logged and answered with a
general error. Failures of timers and tasks are in the log, with the timer.

## Accounts

- A session is a random token in a cookie that scripts can't read. The database has only its hash. It lasts 30 days after the last use.
- Every request looks up its session, so logging out and suspending work at once, and sockets are closed.
- All routes need a login, except for health, login, logout and registration. Admin routes also check the role.

## Deployment

Not done yet. Plan: one machine with Docker.

- **Exactly one server process per world.** No rolling updates: the new one waits for the lock until the old one has saved and stopped.
- A reverse proxy for HTTPS that also passes WebSockets, and serves the built client from the same origin, as the cookie requires.
- PostgreSQL on storage that lasts, reachable only for the server, with a daily `pg_dump` **that has been restored at least once**.
- The settings in [server.md](../configuration/server.md#before-others-can-reach-the-server).

Order of an update: backup, stop the server, `pnpm db:migrate`, start the server, publish the client.
After an unclean stop, nothing has to be done. The next start loads the last saved state and catches up.
