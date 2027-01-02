# The simulation: armies, battles and convoys

Armies, battles, sieges, guns and convoys influence one another, so one piece of code runs them all:
[simulation.ts](../../packages/game-engine/src/military/simulation.ts). What the rules are is in [military.md](../gameplay/military.md) and
[logistics.md](../gameplay/logistics.md). This page is about how they run.

## From moment to moment

`advanceMilitary(ctx, state, until)` repeats:

1. Every rule offers the next moment at which something would happen: two armies meet, a round is due, a convoy arrives, a gun is loaded.
2. The earliest happens. It changes the state and adds an **occurrence** to the list.
3. Again, until nothing happens before `until`.

Encounters are **calculated, not discovered**: both armies move in straight legs at a steady speed, so the moment at which their distance becomes 2 tiles is
the solution of an equation. Hence results don't depend on how often the server looks.

Things at the same moment go in the order of `RANK`: leave, join, meet, guard, guns, bombard, attack on a building, delivery, escort, toll, raid, round. Equal
ones go by id. So two runs never differ.

## The bridge to the server

[military.ts](../../apps/server/src/battles/military.ts) is the only place that connects the engine to rows:

```
rows in memory ──loadMilitary──► MilitaryState ──advanceMilitary──► state + occurrences
      ▲                                                                    │
      └── store armies, battles, convoys, supplies ◄── record each ────────┘
          (loot, trophies, damage, deliveries, messages)
```

The engine says _what_ happened ("building 7 took 30 damage from army 3"). The server does what follows from it in accounts and rows. Arrivals of convoys
are handled one at a time, because what they bring may matter for the next moment, such as shells for a bunker.

What the engine needs from outside is passed in the context: new ids, seeds, terrain, and the search for ways (`route` for convoys, `march` for armies). Without
these two, everybody goes straight, which is what most unit tests do.

## Chance without surprises

Battles use random numbers, but from a **seed** that is drawn once when the battle begins and kept secret. Each round derives its numbers from seed and round.
So a battle that is calculated again, after a refused command or a crash, has the same result, and nobody can improve their luck by trying twice. The seed is
never sent to clients.

The same holds for what a recovery centre finds: its luck follows from the building and the hour.

## Ways over land

- `world/tile-search.ts` finds the shortest way between tiles around terrain that blocks a movement class, and straightens it. It imports nothing, so that
  the same file runs in a worker thread.
- Terrain that an army may cross has no influence on its speed. Only blocked terrain matters.
- A leg is a list of points with one departure and one arrival. Positions, encounters and raids are calculated on each straight piece.
- `RouteService` keeps one router per set of blocked terrain. Previews for the client are searched in a worker, so they don't hold up the queue. Inside a
  turn the search runs at once, with what has been prepared.
- A way that ends short of the goal says so (`reaches: false`).

## Land

[territory.ts](../../packages/game-engine/src/world/territory.ts) spreads the reach of each capital and outpost from tile to tile, and then drops outposts that are
not connected. It is derived from the buildings and **never saved**. `loadLand` keeps the result until a building that holds land changes, and gives it a
version, by which clients are told.

## Auras

[auras.ts](../../packages/game-engine/src/buildings/auras.ts) works out which boosts reach a building, and **from when to when** they work: from construction to
damage, and only while upkeep is paid. Production is split at these moments. So a power station that ran for 20 minutes counts for exactly those.

## Adding a rule

1. Write it as a pure function with a unit test.
2. If it happens at a moment, offer that moment with `consider` and give it a rank. It must change the state such that it is not offered again at once.
3. Add the occurrence type, and handle it in `military.ts`.
4. Mark what changed (`changedArmies`, `changedConvoys`). Unmarked changes are not stored.
5. Run a replay before and after a change that should not alter results ([operations.md](operations.md#replay)).
