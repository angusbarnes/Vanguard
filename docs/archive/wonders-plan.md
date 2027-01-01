# Wonders and curiosities: ten buildings on eight mechanisms

Status: complete, 2026-12-31. The rules are in the spec (7.2, 7.6, 7.7, 8.11, 8.12, 12.7, 14.13). The owner asked to be surprised with 5 to 10 new buildings, not all military, with
effects that other buildings can use later.

## Idea

Until now most buildings have only produced things or fought. These ten change what happens _around_
them: they help neighbours, live off other people's traffic and wars, or tell lies. No building has code
of its own. Each is an entry in the definitions that uses one or more general mechanisms.

## Mechanisms (all optional fields of a definition)

| Field                    | On       | What it does                                                                     |
| ------------------------ | -------- | -------------------------------------------------------------------------------- |
| `auras`                  | building | Own buildings around it get more production, work faster, or send faster convoys |
| `upkeep`                 | building | It only works while it is fed every game hour                                    |
| `toll`                   | building | Takes a share of the goods of foreign convoys that pass                          |
| `recovers`               | building | Gets something back from battles nearby: the wounded, or scrap                   |
| `exhibits`               | building | Holds trophies, and earns an income for each                                     |
| `reveals`                | building | Its owner sees what foreign armies, garrisons and convoys around it consist of   |
| `limit`                  | building | How many may stand per player or in the world                                    |
| `appearsAs`, `drawsFire` | unit     | Looks like something else to others, and attracts more than its share of fire    |

Building types can have tags as well, so that an aura can be meant for `#agriculture`.

## Buildings

| Building        | Mechanism                                         | Why build it                                    |
| --------------- | ------------------------------------------------- | ----------------------------------------------- |
| Apiary          | aura on agriculture, makes honey (food)           | Farms belong around it: layout starts to matter |
| Power Station   | aura on industry, upkeep of fuel                  | Faster factories for as long as the fuel lasts  |
| Railway Station | aura on stores: convoy speed, needed at both ends | Two stations make a line                        |
| Customs House   | toll                                              | Makes a crossroads worth having without an army |
| Museum          | exhibits                                          | Trophies earn coins, but a conqueror takes them |
| Field Hospital  | recovers soldiers                                 | Wars near home cost less                        |
| Scrapyard       | recovers scrap from anybody's losses              | Profits from wars that others fight             |
| Radio Tower     | reveals                                           | Answers "is that army as strong as it looks?"   |
| Film Studio     | makes inflatable tanks                            | Makes the answer a lie                          |
| Clock Tower     | aura everywhere, one per world                    | A race, and then a target                       |

Research: Electrification, Railways, Customs Law, Field Medicine, Antibiotics, Salvage, Radio, Cinema,
Horology. Two new research effects: `convoySpeedPercent` and `recoveryPercent`.

## Decisions that touch the ledger, clock or battles

- **Auras are intervals in time.** Production is worked out from elapsed time, so an aura is "20% from
  this moment to that one", exactly like the completion of research. It ends by itself when the building
  is damaged or not fed. Whatever makes an interval disappear or start anew (repair, destruction, a new
  owner, being fed again) first writes down the production of the buildings around it.
- **Auras of the same type of building do not add up;** the best counts. Different types do.
- **Job speed is fixed when a job starts,** as its duration already was.
- **Upkeep** is paid in the hourly run after collection, from the same sources as food.
- **Tolls** happen inside the military simulation, in order with raids and arrivals. Each player takes a
  toll from a convoy once, so rows of customs houses gain nothing. Trophies are not taxed, and trade
  partners do not tax what they deliver to each other.
- **Recovery is counted over the whole battle** (`floor` of the total less `floor` of what was counted
  before), or 25% of one casualty per round would always be nothing. The nearest building gets it. The
  wounded move from the army to the hospital in the ledger; scrap comes from the battle account.
- **Museum income** is `count x rate` paid hourly through the existing income path.
- **Sight is a separate, private query.** Public army data stays the same for everybody.

## Order

1. Mechanisms in the engine and schemas, with tests. 2. Server and migration. 3. Definitions, research
   and recipes. 4. Client and art. 5. Spec, backlog, full tests, play it.
