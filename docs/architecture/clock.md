# Time

## The game clock is a formula

Nothing counts time. The world has one row in `game_clocks`:

```
game time now = anchor game time + (real time now − anchor real time) × speed      (paused: just the anchor game time)
```

Changing the speed or pausing sets both anchors to the present and then the new speed, so game time never jumps. It takes effect everywhere at once,
because everybody calculates with the same row. Each change also adds a **clock point**. From all points together the server and the client can tell
which real date a past moment in the game had.

Code: [clock](../../packages/game-engine/src/clock) in the engine, `apps/server/src/clock/service.ts` on the server, `useGameTime.ts` in the client, which
runs the same formula and corrects the difference between its own clock and that of the server.

A new world starts with game time equal to real time.

## Which clock?

Every timer has to choose, on purpose. Ask: **if the admin sets the speed to 100, should this be 100 times as fast?**

| Yes: game time                                                     | No: real time                                               |
| ------------------------------------------------------------------ | ----------------------------------------------------------- |
| Whatever happens in the world: building, moving, fighting, growing | What players agree on with each other: offers, trade orders |
| Hourly collection, upkeep, food, schedules                         | How long somebody is away                                   |
| Calendar months for seasonal harvests                              | Market prices and their seasons, merchants                  |
|                                                                    | The tariff at midnight UTC, sessions, clean-up              |

In `timers.ts` this is the difference between `inGame` and `inReality`. Real-time timers get their place among the others by the game time at that moment.

**Consequence for admins:** speed changes the balance between the two. At 10×, ten times the goods meet a market that recovers at the same pace, so prices
fall. Keep that in mind, or adjust the market ([economy.md](../economy.md#what-an-admin-can-do)).

## Change over time without a loop

Quantities that change all the time are stored as **a value, a moment and a rate**, and calculated when needed:

| What                | Stored                                | Calculated when asked                   |
| ------------------- | ------------------------------------- | --------------------------------------- |
| Goods in a producer | Balance, and `lastProductionAt`       | Hours since then × rate, up to capacity |
| Position of an army | The leg: points, departure, arrival   | The point on the way                    |
| Wounds              | Damage and its moment                 | What is left after healing              |
| Research            | Points so far, and since when         | Plus hours × points of all universities |
| People              | Changed each hour with the collection |                                         |

**Settle before you change the rate.** When research finishes, an aura starts or stops, or a building is hit, the amount so far is calculated at the old
rate and stored with the new moment. Functions called `settle…` do that, and `closeSurroundings` must be called before a change that ends or restarts an
aura. If you forget it, the new rate counts for the past as well.

Fractions are kept as time and not as goods: if 2.4 iron are due, 2 are paid and the moment is set so that 0.4 remain owed.

## Rules for code

- Never `Date.now()` or `new Date()` in rules. Engine functions take the time as an argument, in milliseconds. ESLint checks this.
- On the server, `ctx.wallClock` is the real time and `getGameTime` the game time. Tests put in a clock of their own, and so can skip a week.
- Inside a command, use the `now` that it was given. In a handler, use the moment at which it was due.
- Name the clock in the comment of every column that holds a time.
