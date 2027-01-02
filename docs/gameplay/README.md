# Gameplay: how the game works

What a player needs to know to play well, and the rules a developer must not break by accident.

| Document                                       | Read it for                                                             |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| This page                                      | The goal, time, the opening, and the habits that pay                    |
| [buildings-and-land.md](buildings-and-land.md) | Where you can build, borders, builders, damage, repairs, demolition     |
| [production.md](production.md)                 | Extraction, factories, collection, people and food, research, abilities |
| [logistics.md](logistics.md)                   | Stores, links, convoys, schedules, escorts, raids                       |
| [military.md](military.md)                     | Armies, supplies, battles, sieges, artillery, trophies                  |
| [trade-and-money.md](trade-and-money.md)       | Banks, trading with players, trade orders, using the market             |

Numbers here are the values at the time of writing (2027-01-02). The definitions in
[apps/shared/src/definitions](../../apps/shared/src/definitions) win if they differ.

## The game in one paragraph

Up to 16 players share one persistent map. You start with a small grant of materials and no buildings.
You found a capital, extract resources from deposits, turn them into goods and units, move goods in
convoys that others can rob, and send armies to fight, besiege and raid. There is no victory screen:
trophies, land, money and standing are what you make of them. The world goes on while you are away.

## Two clocks

Every timer follows one of two clocks. Knowing which one saves you from surprises.

| Game clock (an admin can speed it up, slow it down or pause it) | Real clock (never stops)                          |
| --------------------------------------------------------------- | ------------------------------------------------- |
| Production, manufacturing, construction, repairs, research      | Market price steps (every 5 minutes)              |
| Movement of armies and convoys, battles, sieges, truces         | Expiry of trade offers, reposting of trade orders |
| Hourly collection, feeding, upkeep, convoy schedules            | The 12 hours of collection after you leave        |
|                                                                 | The daily server tariff, if the admin has set one |

On a world at 10× speed, a 2-hour mine takes 12 real minutes, but a trade offer still lasts 24 real hours.

## When you are away

- Construction, production, research, battles, convoys and schedules all go on.
- **Automatic collection stops 12 real hours after your last connection closes**, with one exact final
  collection at that moment. After that, producers fill their own storage and stop.
- Incomes (capital, museum) keep coming. Schedules keep leaving, with whatever is in the store.

So before a long break: start long jobs, research with a full queue, and make sure there is room in the
stores your producers deliver to.

## A strong opening

You start with 500 wood, 200 iron, 100 copper, 50 gold and 10 crude oil. The first of each of these is
**free and instant**: capital, mine, lumbermill, farm and storage hut.

1. **Place the capital with care.** It is the one building with everything: an income, a support area,
   a defence bonus, and the land that nobody else can build on (reach 8.5, shrunk by rough terrain). A
   second capital costs three times as much. Look for iron, copper and wood nearby, grassland for farms,
   and water or mountains on a side as natural walls.
2. **Place the free mine on the best iron you can find**, the lumbermill next to the best wood, and a farm.
   The grade of the deposit matters: _exceptional_ gives four times what _poor_ gives.
3. **Put the free storage hut in the middle of your producers.** Without a store in reach, goods stay in
   the producers, which stop after 12 hours of production.
4. Build a house early. People let extra builders' huts work, and they take a while to arrive. Do not
   build houses faster than you can feed them.
5. Then a warehouse, a university (one project at a time, so start early), and a barracks.
6. Build a bank before you have real money: your own account holds 250,000, and the market needs one.

## Habits that pay

- **Goods in a store are a target; goods in the main inventory are not.** The main inventory can't be
  raided, but takes only 20,000 of each item.
- **Never let a producer fill up.** Full storage is production lost for good.
- **Order of damage:** a building stops working at the first hit. Keep materials for repairs.
- **Attack with a large advantage.** With twice the value of the same units you win nearly always and
  keep most of your army. Even fights are expensive for both.
- **Let your army stand.** After an hour it is dug in and takes a quarter less damage.
- **Check supplies before you march.** An army with no ammunition fights at 40%.
- **Escort what matters.** A convoy without an escort can be robbed by a single cheap unit type in numbers.

## What others can see

At the moment the whole map is visible: buildings, armies and convoys of others, with what the rules let
you know of them. The contents of stores, garrisons and cargo are hidden unless a radio tower is in reach.
Inflatable tanks look like tanks to everybody but their owner. Fog of war is planned and not built.
