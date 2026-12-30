# Milestone 6 plan: battles

Status: **built without prior review, at the owner's request (2026-12-30).** The decisions below were made by Claude and are open to change. Kept as a historical record; [specification.md](specification.md) describes what was actually built.

Relevant spec sections: 13 to 15, 17.4, 18.6, 20.7 and 21. It also covers **G16**, named capitals.

Acceptance criterion (spec 26):

> Two or more players can fight a persistent battle, reinforce it, retreat and pursue opposing armies, with the results persisting through server restarts.

## 1. Decisions

| #   | Question                                   | Decision                                                                                                                                                                                                                           |
| --- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | How are encounters found?                  | **Calculated, not scanned** (agreed with the owner). Armies move in straight lines at constant speed, so the moment two of them meet has an exact answer. See section 2.                                                           |
| B2  | When does a battle start?                  | When two armies of different players come within **2 tiles** (the spec's example). There is no choice and no diplomacy. Units inside a garrison are safe and take no part.                                                         |
| B3  | How is a round calculated?                 | One formula, no luck, no terrain, no capital bonus (Milestone 7). See section 3.                                                                                                                                                   |
| B4  | How long do battles last?                  | A round every 5 game minutes. 2 against 1 takes about 2 hours, close matches 4, equal armies 11 or more. One number, `damageRate`, controls this.                                                                                  |
| B5  | Whose side does an arriving army take?     | Its owner's side, if they are already in the battle. Otherwise the side it was ordered to join, or the side against the army it pursues. Otherwise it is hostile to the nearest army there.                                        |
| B6  | How does an army retreat?                  | Any **move order given in a battle is a retreat**. The destination must be outside the battle. Until it is 2 tiles from the centre it takes damage but deals none. On leaving it loses 5% of its units (at least one, never all).  |
| B7  | Can a beaten army be caught again at once? | Not for **30 game minutes** after it gets away. Without this, it would be back in battle in the same instant, because the enemy is still next to it.                                                                               |
| B8  | What happens to allies after they win?     | They leave each other alone while they stay where they are. An army that is then given an order gets the same 30 minutes to leave. Otherwise, winning together would start a battle between the winners.                           |
| B9  | How does pursuit work?                     | The army heads for the point where it can **meet** its target, not for where the target is now. It is recalculated whenever the target changes course. If the target enters a garrison or disbands, the pursuer finishes its walk. |
| B10 | Who sees what?                             | Everyone sees a battle, its players and sizes. **Players who took part also see every composition**, losses and rounds.                                                                                                            |
| B11 | Can armies be reorganised in a battle?     | No. Splitting, merging and stationing wait until it is over. Reinforcements arrive as armies.                                                                                                                                      |
| B12 | Who may name a capital (G16)?              | Its owner, and administrators so that they can correct abuse. 24 characters at most; an empty name removes it. Everyone sees the name.                                                                                             |

Not included: sieges and the capital defence bonus (Milestone 7), alliances, animated battles, experience, prisoners and loot.

## 2. Encounters and the military simulation

All of it is one function, `advanceMilitary(ctx, state, until)`, called `advance` below. It holds the armies and battles of a world and repeats:

1. Find the earliest thing that happens next: an army leaves a battle, armies meet, an army reaches a battle, or a round is due.
2. If that is later than `until`, stop.
3. Apply it, at the exact moment it happens.

It is called by the worker when the next thing is due, and by **every army command before the command is carried out**. A player can therefore never act on a state in which an overdue battle has not started yet, however late the worker is.

- **State decides, not events.** The scheduled event `MILITARY_UPDATE` is only an alarm clock. Outdated ones do nothing, and nothing depends on their number or order.
- **One lock per world.** Commands and the worker take turns, using the lock that construction already uses. Meetings involve the armies of several players, and this makes deadlocks and races impossible at the price of parallelism that 16 players do not need.
- **Replacing it later.** Path finding turns one leg into several, which the search for meetings can handle leg by leg. A real-time simulation would replace the inside of `advance` with fixed steps. Commands, storage and client keep the same interface in both cases. This is in the [register](backlog.md) (T14).

## 3. A round of battle

```text
damage dealt by a side   = sum(units × attack) of its armies that are not retreating × damageRate
share of a unit type     = its part of the health on the receiving side
damage taken             = share × 10 / (10 + its defence)
units lost               = whole multiples of the unit's health in the damage taken so far
```

- Both sides strike at the same time, based on the numbers before the round.
- Damage that does not add up to a whole unit is **remembered until the next round** ("wounds"). Without it, small armies could never hurt each other, because every loss would round down to zero.
- Deterministic: the same armies always give the same result. Two identical armies destroy each other, and that battle has no winner.
- Losses leave the game through the ledger, one transaction per round, to a new `battle` system account.

## 4. Database

- `armies` gains `battle_id`, `engageable_from`, `pursuit_target_army_id`, `join_battle_id`, `join_side` and `victory_battle_id`.
- `battles`: place, status, times, round number, winner.
- `battle_participants`: one row per army and battle, with side, status, starting units, losses and wounds.
- `battle_rounds`: what each side lost in each round.
- The spec's `battle_sides` and `battle_events` are not needed: a side is the number 1 or 2, and joining, leaving and falling are times on the participant.
- `buildings.name` for G16.

## 5. API and events

| Endpoint                       | Purpose                                                 |
| ------------------------------ | ------------------------------------------------------- |
| `GET /api/battles`             | Battles in progress, and the player's own finished ones |
| `GET /api/battles/:id`         | One battle with its rounds                              |
| `POST /api/battles/:id/join`   | `{ armyId, side }`: go there and fight on that side     |
| `POST /api/armies/:id/pursue`  | `{ targetArmyId }`                                      |
| `POST /api/armies/:id/move`    | In a battle: retreat                                    |
| `POST /api/armies/:id/stop`    | While retreating: turn and fight                        |
| `POST /api/buildings/:id/name` | `{ name }`                                              |

Live events: `world.battle.changed` (only an id; clients reload) and `world.building.changed`.

## 6. Client

- **Map:** one icon per battle with a bar showing the balance of forces. Armies fighting in it are represented by the icon; retreating ones are drawn.
- **Battle panel:** both sides, losses, time to the next round, history, Join and Retreat.
- **Army panel:** Pursue on a rival's army, Retreat in a battle.
- **Military menu:** battles above the list of armies.
- **Capitals:** a name field in the inspector and a name plate on the map that stays the same size at every zoom level.

## 7. Testing

- Engine: meeting times, interception, leaving a circle, rounds, rounding.
- Server: a full battle, late worker giving the same result as a punctual one, reinforcement, joining a side, retreat, pursuit, commands during overdue battles, simultaneous orders, restart, visibility. The ledger audit runs after every test.
- Browser: deployment, movement and a battle between two players.
