# Stage 5: the economy in memory

Agreed with the owner, 2027-01-01. The answers are in section 7. **Completed the same day.** The results are in the specification: 8.13 for the cap and the keep, 18.16 for the measurements.

## 1. In short

- **What changes:** goods and units live in the server's memory. Production, collection, food, upkeep and income change only memory, and are saved together every 5 seconds. Coins, trophies and the ownership of buildings keep their ledger.
- **What players notice:** collecting everything should take under 50 ms on the server, against 150 to 200 ms now. The game also stops pausing for about a second at every game hour.
- **What does not change until the last step:** the rules. The same world run through the old and the new code must end with the same goods in every store.
- **The last step is a new rule:** at most 20,000 of each item in the main inventory. All three active players are above that today (section 6).

## 2. Where the time and space go today

Measured on a copy of the live world with 841 buildings, 2027-01-01.

|                             | Now                   | Of which waiting for the database |
| --------------------------- | --------------------- | --------------------------------- |
| Collect all, 366 buildings  | 154 to 204 ms         | 82 to 89%                         |
| Collect all, nothing there  | 9 ms                  | 7 ms                              |
| One game hour of timers     | 966 ms                | 718 ms                            |
| Twelve game hours of timers | 11.8 s, 7,006 queries |                                   |

At speed 60 a game hour passes every minute, so the world stands still for about a second each minute.

**The journal is 392 MB of the 426 MB database,** after two days. Four routine kinds of entry make up 99.6% of its 2.3 million rows:

| Kind                      | Share |
| ------------------------- | ----- |
| Collection                | 69%   |
| Jobs started and finished | 21%   |
| Food and upkeep           | 6%    |
| Income                    | 3%    |

Almost all jobs are single batches of factories and refineries that run without a break: 90,000 rows in two days.

**What saving would cost instead:** 30 changed balances take 3 ms. The production times of 366 buildings take 49 ms in one statement, but 8 ms in parts of 150, because of the slow path for large requests (spec 18.16).

## 3. How it will work

### Who holds what

| State                                                                 | Now                                         | After stage 5                                |
| --------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------- |
| Goods and units in every store, garrison, army, convoy and open offer | Memory and database together, by the ledger | Memory; the database has the last save       |
| Production, jobs, food, upkeep, construction, research progress       | Saved one by one                            | Memory; saved in groups                      |
| Coins, trophies, ownership of buildings                               | Ledger                                      | Ledger, as now                               |
| Trade offers, market prices                                           | Database                                    | Database, as now                             |
| What happened to goods                                                | Journal: every movement                     | Notable events for 30 days, and daily totals |

### When things are saved

1. **A player's command is saved before the player gets an answer,** as now.
2. **The routine economy is saved every 5 seconds,** or with the next command if that comes first.
3. **Battles, arrivals, raids, destruction and trades are saved at once,** as now. They involve chance or other players.

**One rule keeps this safe: every save contains everything that has changed since the last one, in one transaction.** So the database always holds the whole world as it was at one moment, never a command without the production that it relied on.

**After a crash** the server loads the last save and works through the missing seconds again. The routine economy has no chance in it and a fixed order (spec 19.2), so the result is the same. Coins earned in those seconds are in the same save as the goods, so they cannot be paid twice. The same happens if a save fails.

### How goods move

One function moves goods between two stores, or between a store and a named source or use, such as "grown" or "eaten". It changes memory and refuses to take more than there is. It also adds to a running total per day, player, item and reason. Two things follow:

- **A check that replaces the journal for goods:** what is in all stores must equal what there was, plus what was made, minus what was used. `pnpm world:verify` checks it, and so do the tests after every turn.
- **Statistics nearly for free,** such as iron mined per day.

### Where the rules go

The economy becomes plain functions in `packages/game-engine` that work on the world in memory, with no database in them. They can then be tested in milliseconds, and stage 7 can call them on its ticks.

**A change from the outline: factories keep making one batch after another,** rather than having the output of a period calculated with a formula. Several factories often share one store, and then the order of the batches decides who gets the last iron. In memory a batch costs almost nothing, so a formula would add risk without a gain. What goes is the database row per batch.

## 4. Steps

Each step is playable, is tested, and is merged by itself.

| Step                           | What                                                                                                                                                                           | Result                                                                               | Size |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ---- |
| **5.0** Groundwork             | The comparison tool (section 5). Save production times in parts of 150, which is a small gain at once                                                                          | A safety net before anything moves                                                   | S    |
| **5a** Goods in memory first   | The ledger function calculates in memory, and writes final amounts and the journal once per turn instead of once per movement                                                  | Far fewer queries; the journal is still complete, so `ledger:verify` proves the step | M    |
| **5b** Goods leave the journal | Running totals, the new check, notable events, and the cleared journal                                                                                                         | The database shrinks by about 90% and stops growing that way                         | M    |
| **5c** Saving in groups        | The 5 second save and the recovery after a crash                                                                                                                               | Game hours and collecting no longer wait for the database                            | M    |
| **5d** Rules into the engine   | One system at a time: production and collection; jobs; construction, repair, upkeep, people, income and research; then stores, convoys, and the goods side of trade and market | No new behaviour; simpler code and fast tests                                        | L    |
| **5e** The cap                 | 20,000 per item in the main inventory, with the rules of section 6                                                                                                             | The first change of the rules                                                        | M    |

**This order differs from the outline,** which moves the systems first and takes goods out of the ledger at the end. All 37 places that move goods already go through one function, `postTransaction`. Changing what is behind it first means that there are never two ways to move goods side by side, which the plan named as the likeliest cause of lost or doubled goods. It also brings the speed before the long part.

**If you want to stop early,** 5c is a good place: the speed is there, and 5d mostly helps later stages.

### What needs particular care

- **5a:** a command that is refused must put all goods back. Memory can already take back changes, and the tests compare it with the database after every turn.
- **5b:** the journal is append-only, so this needs a migration. It removes the entries for goods and units, and keeps those for coins, trophies and buildings. Each kind balances by itself, so what remains is still correct. A full backup comes first. Two screens read the journal and need a new source: the History tab, and the traded amounts on the economy page.
- **5c:** some 15 places still read the world from the database directly (trade, army history, economy page, clean-up). Each must move to memory or be shown to tolerate being 5 seconds behind. Stopping the server normally saves first.

## 5. How we will know it is right

- **The comparison:** run two copies of the live world for some game days, one with the old code and one with the new, with the same chance in battles. Every store, building, army and account must be equal. This runs for every step up to 5d.
- **The crash test** of stage 4 is extended: kill the server between saves, restart it, and compare with a world that never stopped. No goods or coins may be lost or doubled.
- **The goods check** after every turn in all tests, and on the live world after each merge.
- **Measured again** on the copy used here, and on the 400 x 400 world of stage 4.

**Stage 5 is done when:**

- collecting everything takes under 50 ms on the copy, and a game hour of timers under 100 ms;
- no routine movement of goods writes a row of its own;
- a crash loses nothing that a player was told;
- the cap holds on every way that goods can arrive, except those named in section 6.

The two times are targets, not measurements. They follow from the 20 to 27 ms that collecting takes without the database, plus about 11 ms for saving.

## 6. The cap of 20,000

**What is in the main inventories today, above 20,000:**

| Player              | Items over the cap | Largest           | Own stores                                           |
| ------------------- | ------------------ | ----------------- | ---------------------------------------------------- |
| john_chucklenuts_II | 7                  | 715,048 iron      | None                                                 |
| Bignuts             | 6                  | 453,258 crude oil | One storage hut                                      |
| admin               | 9                  | 157,044 iron      | Three fulfillment centres, seven warehouses, one hut |

Two of them have almost nowhere to put it. So the cap should take nothing away, and only stop more from arriving.

| How goods arrive                                    | Proposed                                                                                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Collection, by hand or hourly                       | What fits; the rest stays in the building                                                                                                          |
| Income of a capital                                 | What does not fit is lost, as with coins                                                                                                           |
| Buying on the market                                | Refused if it does not fit; choose a warehouse instead                                                                                             |
| Convoys and trade deliveries to a capital           | Room is reserved when they are sent or agreed, as for a warehouse; refused without room                                                            |
| Loot from destroying a building                     | Into a keep, a new building that holds 1,000,000 things. Without one, or when it is full, into the main inventory; what does not fit there is lost |
| Returned from a cancelled offer or building project | Always let in, even above the cap, so that nothing is lost                                                                                         |
| Given by an admin                                   | Always let in                                                                                                                                      |

- Units and trophies do not count.
- Each item has its own 20,000, so a full stock of iron does not stop wood.
- The dearest single cost in the game is 20,000 iron, for a fulfillment centre. It can just be paid from a full main inventory. Anything dearer in future must be paid from a warehouse.
- The interface shows how full each item is, and warns before something is lost.

## 7. Decisions of the owner (2027-01-01)

|     | Question                                                      | Answer                                                                                                                                                                                           |
| --- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | How long do players see the history of their goods?           | 30 days of notable events; routine as one line per day. Coins stay for ever                                                                                                                      |
| 2   | May the old journal of goods be deleted, after a full backup? | Yes                                                                                                                                                                                              |
| 3   | What happens to goods above 20,000 when the cap starts?       | They stay, and nothing more of that item comes in until it is below                                                                                                                              |
| 4   | Are players warned before the cap starts?                     | No. They lose nothing, and will see soon enough that they are overburdened                                                                                                                       |
| 5   | Is the table of arrivals in section 6 right?                  | Yes, except for loot: it goes to a new building, the **keep**, which holds 1,000,000. Goods can be taken out of it, but never put in, by hand or automatically. Income that does not fit is lost |
| 6   | Do some stores take only certain goods?                       | Not now                                                                                                                                                                                          |

## 8. Risks

| Risk                                                  | What limits it                                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Goods lost or doubled during the move                 | One function for all movements from the first step; the comparison; the goods check |
| The world after a crash differs from what players saw | Whole saves only; no chance in what is saved late; the extended crash test          |
| Something reads old values from the database          | The list of direct reads is worked through in 5c before saving is delayed           |
| A wrong amount is harder to trace without a journal   | Daily totals by reason, notable events, and the backup                              |
| The cap upsets players                                | It comes last, by itself, takes nothing away, and is a number in the definitions    |
