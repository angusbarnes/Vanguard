# Logistics

Goods are always in one place. This page is about where, and how they get from there to somewhere else.

## Stores

| Store             | Holds                   | Can be looted | Notes                                                              |
| ----------------- | ----------------------- | ------------- | ------------------------------------------------------------------ |
| Main inventory    | 20,000 of **each** item | No            | One for you, whatever the number of capitals                       |
| Storage hut       | 10,000 in all           | Yes           | Collects and supplies within 3 tiles                               |
| Warehouse         | 100,000 in all          | Yes           | Collects and supplies within 5 tiles                               |
| Fulfilment centre | 10,000,000 in all       | Yes           | No collecting: fill it with links and convoys                      |
| Keep              | 1,000,000 in all        | Yes           | Only for what you looted. It can't be filled by hand               |
| Recovery centre   | 1,000,000 in all        | Yes           | **Destroys** 1,000 an hour, with a small chance of a coin for each |

Every good counts as 1. You can set a limit per item on a store, so one good does not crowd out the rest.

A capital is the door to the main inventory. Goods move by hand, at once, between the main inventory and a
store **within 6 tiles of one of your capitals**. Everything further away needs a convoy.

## Links

A link is a choice you make on a building. Both reach up to 10 tiles.

- **Deliver to:** the hourly collection brings its goods to this store and nowhere else.
- **Draw from:** the building takes its inputs, upkeep and food from this store and nowhere else.

Without a link the warehouse settings decide: _collect_ and _supply_ can be switched off for each. A link
replaces them completely. If the linked store is full, goods wait; if it is empty or damaged, work stops. That
is useful when you want to reserve a store, and a trap when you forget it.

Alt shows the links on the map: green for deliver, red for draw, blue for schedules, faint for automatic.

## Convoys

- Speed is **6 tiles an hour** for any amount of cargo. So one big convoy is cheaper in slots, and ten small
  ones spread the risk.
- You can have **10** at once (15 after Dispatch Offices, 25 after Freight Network). **Each schedule takes one
  slot all the time**, even while paused. Trade deliveries and plunder take none.
- Room at the destination is checked and reserved when it leaves.
- It can't be recalled. If its destination is lost, it turns to your nearest store.
- Convoys drive round water and mountains. One that you send without a way there stops as near as it gets, waits
  6 hours and goes back. The dialog warns you; a schedule does not send it at all.
- Two capitals share the main inventory, so there is nothing to send between them.

### Making them faster

Research and auras add up. A railway station counts only if **both ends** are within 3 tiles of one, and then
adds 200%: 18 tiles an hour. An escort slows the convoy to its own speed.

### Schedules

A schedule sends goods from one store to another every 1 hour to 30 days. Both ends must be
stores of at least 100,000: storage huts do not qualify, **nor do capitals**. A keep can only be the start. For each
good you set how much goes at most, and how much always stays behind.

- The first leaves at once.
- Only one convoy of a schedule is on the road at a time. With a long way, a short interval skips departures.
- A departure is also skipped while either end is damaged, there is nothing to send, no room, or no way. The
  schedule shows the last reason.

### Escorts

An army within 1 tile of the departure store, with no other orders, can go along. It fights whoever attacks it
before the convoy can be raided. On a schedule, the escort returns by itself and the next departure waits for
it; if the army is gone for good, convoys go alone.

## Raiding

- Order an army to raid a convoy, or switch on **raiding** to let it rob every foreign convoy in reach.
- It must come within 1 tile. Each unit carries off 20 goods (decoys none): 50 infantry take 1,000.
- The plunder leaves as a convoy of **your own**, to your nearest keep, or else your nearest store. It can be
  raided in turn.
- After a raid that convoy is safe for 30 minutes.
- Trophies can't be taken from a convoy, and the two parties of a trade can't raid its deliveries.
- Raiding ends the protection of a truce.

To defend: escorts with fast units, several small convoys, routes inside your own land, railways. To attack: a
cheap standing army in raiding mode on a narrow pass, with a keep behind it.

## Tolls

A customs house takes 5% of each good from every foreign convoy that passes within 3 tiles, once per owner and
convoy, rounded down. Trade partners do not pay each other. Nothing stops it but another route.

## Recipes for a good network

1. **Starter cluster:** storage hut in the middle, producers within 3 tiles, capital within 6 to move goods by hand.
2. **Industrial cluster:** a warehouse with factories and a power station within 4 to 5 tiles, fed by a
   schedule that brings raw materials and another that takes finished goods to the front.
3. **Front depot:** a warehouse behind the line, set to supply. It fills the armies near it with ammunition,
   fuel and shells.
4. **Overflow:** limits on bulk goods in every warehouse, and a fulfilment centre or a sell order on the market
   for the rest.
