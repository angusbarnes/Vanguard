# The world process: life cycle, turns and timers

## Life of the server

`apps/server/src/bootstrap/server.ts` starts everything, and `buildApp` in `app.ts` puts it together.

| Step                       | What happens                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 Configuration            | The environment is checked ([server.md](../configuration/server.md#environment)), and so are all definitions. Anything wrong stops the start     |
| 2 Claim the world          | Takes a lock in PostgreSQL (an advisory lock, on a connection of its own). If another server has it, this one waits up to 15 s and then gives up |
| 3 Prepare                  | Brings the table of assets in line with the definitions. Makes sure the world has a clock, system accounts, and a next collection and tariff     |
| 4 Routes, sockets          | Registers the HTTP routes and Socket.IO. Everybody counts as absent until they connect                                                           |
| 5 Listen                   | Players can connect                                                                                                                              |
| 6 Periodic tasks           | [See below](#what-runs-by-itself). The first run catches up with everything that happened while the server was off                               |
| The world is loaded        | By the first turn that needs it, in one snapshot of the database                                                                                 |
| Stop (`SIGINT`, `SIGTERM`) | Stops the tasks, closes the sockets and routes, **saves what is only in memory**, releases the lock, closes the connection                       |

If the connection with the lock breaks, another server could take over. So the queue closes, and players get `WORLD_NOT_AVAILABLE`. When the lock
is back, the memory is thrown away and loaded again.

## The queue

`WorldQueue` in `world/queue.ts` is a chain of promises. Each turn starts when the one before is completely done, including its save. That is the
**event loop of the game**: Node's own loop goes on beside it for the network, but only one turn touches the world.

| Function                    | Use it for                                                             | What it does                                                                           |
| --------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `runInWorld`                | Commands of players and admins that touch the game                     | Does what is overdue, brings armies up to date, runs the command, lets the world react |
| `inTurn`                    | Changes that armies have nothing to do with: clock, settings, presence | One transaction                                                                        |
| `readWorld`                 | Everything that shows the world                                        | Waits for its turn, and loads the world if needed. Changes nothing                     |
| `changeWorld`, `runRoutine` | Inside the core only: a turn that needs several transactions           |                                                                                        |

**Never call one inside another.** The inner one would wait for the outer one for ever, so the queue refuses it with an error. Functions that work
inside a turn take `tx` as an argument; functions that take a turn take `ctx`.

Keep turns short, because everybody waits for them. No network calls. Looking for ways over land for previews happens in a worker thread,
outside turns.

## Anatomy of a command

`runInWorld(ctx, worldId, async (tx, now, military) => …)`:

```
take a turn
├─ finish what is overdue      each timer in a transaction of its own, in the order of time
│                              more than 1 s of it → refused with WORLD_CATCHING_UP (and what was done stays done)
├─ fix the moment: now         nothing can become due during the command
├─ load the simulation         armies, battles, convoys, buildings from memory
└─ one transaction
   ├─ bring it up to now       repairs, encounters, rounds
   ├─ YOUR COMMAND             reads memory, changes rows, or throws an AppError
   ├─ load buildings again     the command may have changed them
   ├─ let the world react      an army that was just sent may be in a battle at once
   ├─ note the next moment     at which something military happens
   ├─ resume production        for buildings that waited for inputs which may be there now
   └─ save all changed rows, and commit
then: send events to players
```

What a failure does:

| What goes wrong                      | The database            | The memory                           | Why                                                      |
| ------------------------------------ | ----------------------- | ------------------------------------ | -------------------------------------------------------- |
| `AppError`: the rules refuse it      | Rolled back             | Undone, step by step                 | Nothing happened. Cheap, as it is normal                 |
| Any other error, or the commit fails | Rolled back, or unknown | Thrown away, loaded at the next turn | Nobody can be sure what the database has, so it is asked |

So commands can change first and check later, as long as they throw.

## The world in memory

`WorldMemory` mirrors the tables that rules look at again and again ([list](data.md#who-has-what)). Its rows:

- are found with `memoryOf(tx)`: by key, or by an index such as `buildings.by('owner', playerId)`. Outside a turn this throws;
- are **frozen**. To change one, call `changeRow(tx, table, key, { … })`. To calculate on one, copy it first;
- are added with `addRow`, removed with `deleteRow`. Lines of history go through `addHistory`.

The turn keeps an undo log, and a list of what the database lacks. At the end it writes the difference, a few statements for all rows together.

**The trap:** SQL within a turn does not see what the turn has changed in memory. Before a statement that reads or refers to such rows, call
`saveChanges(tx)`.

## Routine work is saved later

Collection and finished jobs happen all the time, and nobody would notice if they happened twice in the same way. Handlers marked `isRoutine` therefore
change **memory only**. They are saved with the next command, or by the task `save-world` after at most `SAVE_INTERVAL_MS`.

- After a crash, up to 5 s of routine work is gone. Its timers are due again at the next start, and it happens again **with the same result**. That is
  why routine handlers must use neither chance nor the wall clock.
- If one turns out to need the database, it is undone and runs again in a normal transaction, by itself.
- What players are told must not be taken back. If it sends more than "look again", it is saved at once.
- With `SAVE_INTERVAL_MS=0` everything is saved at once, for looking into problems.

Commands are always saved before they are answered.

## Timers: nothing is scheduled

There is no table of events. `waitingIn` in `scheduler/timers.ts` reads from the world what it is waiting for: a building has `constructionCompletesAt`, a
job `completesAt`, a schedule `nextDepartureAt`. So a timer can't be lost, and can't be left over when its building is destroyed.

`processDueTimers` takes a turn for each timer that is due, always the earliest. Those of the same moment go in this order:

| Timer                            | Clock | Routine | What happens                                                             |
| -------------------------------- | ----- | ------- | ------------------------------------------------------------------------ |
| `ARMY_ARRIVAL`                   | game  |         | Tells players that armies arrived                                        |
| `WORLD_SIMULATION`               | game  |         | The next military moment: encounter, round, strike, raid, convoy, repair |
| `BUILDING_CONSTRUCTION_COMPLETE` | game  |         | The building starts to work                                              |
| `MANUFACTURING_COMPLETE`         | game  | yes     | Output is there; a continuous building starts the next                   |
| `RESEARCH_COMPLETE`              | game  |         | Effects start; the next in the queue begins                              |
| `TRADE_EXPIRY`                   | real  |         | What was offered goes back                                               |
| `TRADE_ORDER`                    | real  |         | Posts a repeated order                                                   |
| `OFFLINE_COLLECTION`             | real  |         | The last collection for an absent player                                 |
| `AUTO_COLLECTION`                | game  | yes     | Collection, recycling, upkeep, food                                      |
| `CONVOY_SCHEDULE`                | game  |         | A convoy leaves, or the reason why not is noted                          |
| `SERVER_TARIFF`                  | real  |         | The daily tariff                                                         |

- **Handlers work at the moment at which the timer was due**, not at the present. So the result is the same however late the server is.
- A handler **must change what its timer was read from**, or the timer would be due for ever. The processor checks that.
- After a failure it is tried again after 5, 10, 20 and 40 s, while others go on. After the fifth failure it is set aside until the next start. Those that
  repeat (`moveOn`) skip that occurrence.
- If catching up takes long, players see how far it is (`world.catchup.changed`).

### Adding a timer

1. Store the moment in a column of the thing it is about. Choose the clock on purpose ([clock.md](clock.md#which-clock)).
2. Add a type to `TIMER_TYPES`, at the right place among those of the same moment, and read it in `waitingIn`.
3. Add a handler in `handlers.ts`, within `inStep`. It must clear or move the moment. Give it `moveOn` if it repeats.
4. Mark it `isRoutine` only if it happens very often, and needs no chance, no wall clock and no database.

## What runs by itself

| Task                     | Every                         | What it does                                                         |
| ------------------------ | ----------------------------- | -------------------------------------------------------------------- |
| `process-timers`         | `EVENT_POLL_INTERVAL_MS`, 2 s | Does up to 500 timers that are due                                   |
| `advance-market`         | 5 s                           | Price steps that are due, then trade orders that the new prices fill |
| `save-world`             | `SAVE_INTERVAL_MS`, 5 s       | Saves routine work                                                   |
| `purge-expired-sessions` | hour                          |                                                                      |
| `purge-finished-work`    | hour                          | Jobs after 3 days, movements of goods after 30, old prices           |

These follow the real clock and are about the **process**. They only decide how soon the server notices something, never when it counts as having
happened. A task never overlaps with itself.
