# Economy

How prices are worked out, what an admin can do about them, and which rule decides where goods and coins come from and go to.

- [The market](#the-market)
- [Where money comes from and goes to](#where-money-comes-from-and-goes-to)
- [What an admin can do](#what-an-admin-can-do)
- [Reading the economy page](#reading-the-economy-page)
- [Payment and reception](#payment-and-reception): the rules, in tables
- [The code behind it](#the-code-behind-it)

Advice for players is in [trade-and-money.md](gameplay/trade-and-money.md).

## The market

Every resource with a `market` block in its [definition](configuration/definitions.md#market) is traded. Everything about prices is in **real** time.

```
price the market pays = basePrice × e^drift × pressure factor
price the market asks = price it pays × (1 + spread)
```

**Drift** is the rest of the world, and **pressure** is what players did. They are kept apart, so the market can forget one without the other.

### Pressure: what an order does

Pressure `P` is how much more players have sold than bought, as far as it is not forgotten. With `floor` = `market.priceFloor` (0.1) and the `depth` of the commodity:

```
after selling (P > 0):   factor = floor + (1 − floor) × depth / (depth + P)
after buying  (P < 0):   factor = 1 + (1 − floor) × |P| / depth
```

So selling brings the price towards the floor but never below it, and buying raises it without a limit. An order is charged the **area under this curve**, as if every piece
were traded by itself. That is why splitting an order changes nothing.

Iron (base price 10, depth 500,000, spread 2%), from rest, before tax:

| Amount  | Selling brings | Per piece | Buying costs | Per piece |
| ------- | -------------- | --------- | ------------ | --------- |
| 1,000   | 9,991          | 9.99      | 10,210       | 10.21     |
| 10,000  | 99,111         | 9.91      | 102,918      | 10.29     |
| 100,000 | 920,447        | 9.20      | 1,111,800    | 11.12     |
| 500,000 | 3,619,162      | 7.24      | 7,395,000    | 14.79     |

Sales are rounded down and purchases up. The **tax** is a share of this, rounded up. It is taken off what a seller gets, and added to what a buyer pays.

An order is refused if it would bring nothing after tax (`WORTH_NOTHING`), if the market has too little (`MARKET_SOLD_OUT`), or if the price has gone past the limit that the client
sent along (`PRICE_CHANGED`).

### A step, every 5 minutes

1. **Pull:** the drift goes back towards its aim. Without a target that is the normal price of the season, and half the way takes `reversionDays`. With a target of the
   admin it is that, and half the way takes 24 hours.
2. **Trend and noise:** random, of such a size that a day moves the price by about `volatility`. They are missing if `marketDrift` is off.
3. Both together move the price by at most `maxStepPercent` (0.8%).
4. **Forgetting:** half the pressure is gone after 12 hours, within what the 0.8% leave.

Since every spread is larger than 0.8%, buying and selling again around a step always loses money. Steps missed while the server was off are caught up. They go on while the game is paused.

Every hour, **merchants** bring 3% of the normal stock until the market has that much again: half of `depth`. They never take goods away. What players sell adds to the stock.

After each run of steps, [trade orders](#trade-orders) that fit the new prices are filled.

### How much money can a commodity create?

Steady selling keeps up a steady pressure: about 0.72 of what is sold in a day. So with sales of `S` a day:

`coins a day ≈ S × basePrice × (0.1 + 0.9 × depth / (depth + 0.72 × S))`

| Iron sold per day by everybody | Price factor | Coins a day |
| ------------------------------ | ------------ | ----------- |
| 50,000                         | 0.94         | 470,000     |
| 200,000                        | 0.80         | 1,600,000   |
| 1,000,000                      | 0.47         | 4,700,000   |

The part above the floor can't bring more than about **1.25 × depth × basePrice** a day, however much is sold. That makes `depth` the main dial for inflation, and the
floor the second.

## Where money comes from and goes to

| Creates coins                      | Destroys coins                                        | Only moves them            |
| ---------------------------------- | ----------------------------------------------------- | -------------------------- |
| Selling to the market              | Buying from the market                                | Trades between players     |
| Museums and other incomes in coins | The costs of buildings, repairs and research in coins | Transfers between accounts |
| Coins found in recovery centres    | What is left in a destroyed bank                      | Robbing a bank             |
| Gifts of an admin                  | The tariff and market tax (to the treasury)           |                            |

The **treasury** is where tariff and tax end up. Nobody can spend it, so for players that money is gone.

## What an admin can do

Market controls are at `PUT /api/admin/market/:assetId` and in the admin window, tax and tariff in the [world settings](configuration/server.md#world-settings-put-apiadminsettings). Every change needs a
reason, and is recorded.

| Control               | What it does                                                                                                                 | What it doesn't do                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `price`               | The market pays this from now on. It sets the drift so that the price is right with the present pressure, and ends the trend | It does not hold. The price goes back to normal within days, or to the target |
| `target`              | Where the price goes, half the way a day, and then stays near. `null`: back to normal                                        | It is the price **before** what players do to it, and it replaces the season  |
| `spread`              | The gap between selling and buying. `null`: back to the definition                                                           | Must be above 0.8%                                                            |
| `stock`               | Adds or removes goods. Limits how much can be bought                                                                         | It has **no** influence on the price                                          |
| `marketTaxPercent`    | Makes all trade on the market dearer, and takes money out                                                                    | Does not apply to trades between players                                      |
| `serverTariffPercent` | Takes a share of all coins each midnight UTC, from every account, the fullest first, frozen ones too                         | Coins set aside in open offers are not touched                                |
| `marketDrift`         | Off: no chance in prices. They go to normal or to the target                                                                 | Players' pressure still works                                                 |

### Recipes

| You want to…                               | Do this                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Shift a price for good                     | Set `target`. Add `price` with the same value if it should happen at once                                                                                                |
| A short crisis ("the mines are on strike") | Set `price` high and leave `target`: it fades by itself over the `reversionDays`                                                                                         |
| Freeze prices for an event                 | Turn `marketDrift` off. For full control, also set targets                                                                                                               |
| Slow inflation down                        | Raise the market tax first (1 to 3%): it hits exactly where money is made. Then lower the targets of what is sold most. In the long run, lower `depth` in the definition |
| Take out money that piled up               | A small tariff, such as 1% a day for a week. It hits savers, not trade. Announce it: players can hide coins in offers                                                    |
| Help poor players                          | Raise the targets of crops and wood, which everybody can make, rather than giving out coins                                                                              |
| Make something scarce                      | Remove `stock`, and expect merchants to refill it: 3% of the normal stock an hour. To keep it empty, repeat it, or lower `merchants.percentPerHour`                      |
| Stop trade in one good                     | Set a high `spread` (up to 1, which doubles the buying price) and a low target. To end it, remove `market` from the definition                                           |
| Make up for a fast game clock              | At speed 10, ten times the goods arrive per real hour. Raise `depth`, or lower `pressureHalfLifeHours`, or accept lower prices                                           |

Example: crude oil has made its producers rich. Set the target from 15 to 11: `{ "changes": { "target": 11 }, "reason": "Oil glut" }`. After a day it is about 13, after two 12. Buyers such as
owners of factories gain from it. Look at the price index and the creation of money a week later.

## Reading the economy page

| Figure                       | Meaning                                                                                                                       | What to look for                                              |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Supply, and coins per player | In accounts, and set aside in offers                                                                                          | Grows faster than the players do: inflation                   |
| Created and destroyed        | Per day, for 14 days. What goes to the treasury is listed by itself                                                           | Created much higher than the other two together               |
| Price index                  | The average of prices compared to base prices, 100 being normal. Per day: what was paid on the market compared to base prices | Under 80 for long: players sell more than the market can take |
| Treasury                     | All that tariff and tax have taken so far                                                                                     |                                                               |

## Payment and reception

Every payment asks two questions: **which accounts or stores may give**, and **in what order**. Every reception asks a third: **what if there is no room?** The answers differ on purpose, and this
is where they are written down.

### Terms

- **Own account:** holds 250,000, can't be raided, is never frozen. **Bank account:** one per finished bank, 10,000,000.
- **Frozen:** the bank is damaged, or an army that is ordered to attack it is within 2 tiles. Nothing goes in or out, except the tariff.
- **Chosen account, chosen store:** what the player set as "pay from". Or **automatic**. At first, the chosen account is the own account.
- **Store:** the main inventory, or a finished building with storage. Recovery centres never pay.

### Paying

| What is paid                                                                      | Goods from, in this order                                                                                        | Coins from                                      | If there is too little                                                    |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------- |
| <a id="paying-for-orders"></a>**Orders:** construction, repair, research          | Chosen store **only**. Automatic: main inventory and **all** stores wherever they are, the fullest first         | Paying accounts                                 | Refused. For construction and research: [buy it](#buying-what-is-missing) |
| <a id="supplies-of-a-building"></a>**Supplies of a building:** jobs, upkeep, food | Linked store **only**. Otherwise stores that supply and have it in reach, nearest first, then the main inventory | Paying accounts; frozen ones give nothing       | A job that is ordered is refused. Anything that runs by itself waits      |
| **Supplies of armies**                                                            | At a garrison or capital, or near a supplying store: supplying stores nearest first, then the main inventory     | –                                               | The army takes what there is                                              |
| **Selling on the market**                                                         | Main inventory, or the warehouse named in the order                                                              | –                                               | Refused                                                                   |
| **Buying on the market**                                                          | –                                                                                                                | Paying accounts                                 | Refused                                                                   |
| **Trade offers**                                                                  | Main inventory, or the store named in the offer. **Not** the chosen store                                        | Paying accounts                                 | Refused                                                                   |
| <a id="trade-orders"></a>**Trade orders**                                         | Supplies of the trading post, but **all from a single store**: the first that has enough                         | Paying accounts, in advance                     | One-time: refused. Repeated: waits for the next time                      |
| **Server tariff**                                                                 | –                                                                                                                | **All** accounts, the fullest first, frozen too | Never, as it is a share                                                   |

**Paying accounts:** the chosen one only. If it is frozen the answer is `ACCOUNT_FROZEN`, and if it is short `INSUFFICIENT_ASSETS`, even when others are full. Automatic: all that are not
frozen, the fullest first.

If a cost names a tag (`#food`), exact goods are taken before tags. For a tag, the first store gives all it has of any fitting goods, before the next store is asked.

### Where automatic selection differs

"Automatic" means something else for orders and for buildings. This is the most common surprise:

|                         | Orders of the player                  | Supplies of a building                                      |
| ----------------------- | ------------------------------------- | ----------------------------------------------------------- |
| Which setting counts    | The player's "pay from"               | The building's link. **The player's "pay from" is ignored** |
| How far                 | Everywhere                            | Only stores in reach, plus the main inventory               |
| Order                   | **Fullest** first (all goods counted) | **Nearest** first                                           |
| Main inventory          | One of them, sorted by how full it is | Always **last**                                             |
| Store set not to supply | Pays                                  | Does not                                                    |
| Damaged store           | Pays                                  | Does not                                                    |
| Keep                    | Pays                                  | Does not, as it does not supply                             |
| Chosen store is lost    | Back to automatic                     | The link ends, so back to automatic                         |

Why: an order is a decision of the player about all they own. A building is a thing in a place, and lives on what is around it.

### Receiving coins

Coins go into the accounts **in this order**: the chosen one, the own account, then banks, the oldest first. With automatic payment the own account comes first, as it is safe. Frozen ones are passed
over, and each is filled up to its limit before the next.

| What is received                                                                                    | If it does not fit                                                                     |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Sales on the market, payment from another player                                                    | **Refused:** nothing happens. In a trade, if the seller has no room, the buyer is told |
| Trade orders that sell to the market                                                                | Not filled now; tried again after the next price steps                                 |
| Income (museum), coins found in recovery centres                                                    | **Lost**                                                                               |
| Refunds, returned offers, change from a buy order, gifts of an admin, money of a bank that was sold | **Goes over the limit** of the own account                                             |
| Robbing a bank                                                                                      | The robber gets only what fits. The rest stays in the bank                             |
| Transfer between own accounts                                                                       | Refused                                                                                |

The principle: what you **do** is refused if it can't work. What you were **given** may be lost. What was **yours already** is never lost.

Money from a trade goes first to the account from which the offered coins came, or which the seller used when making the offer, if there still is room in it.

### Receiving goods

| What is received                                         | Goes to                                                                                                         | If it does not fit          |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Hourly collection                                        | The linked store only. Otherwise collecting stores in reach, nearest first. **Never the main inventory**        | Waits in the building       |
| Collecting one building by hand                          | Main inventory                                                                                                  | The rest stays              |
| _Collect all_                                            | As each hour, then the main inventory                                                                           | The rest stays              |
| Income of capitals                                       | Main inventory                                                                                                  | Lost                        |
| Output of a job                                          | Stays in the building                                                                                           | No limit there              |
| Market purchase                                          | Main inventory, or the store named                                                                              | Refused                     |
| Convoys                                                  | Their store. Room was kept for them                                                                             | (Refused before they leave) |
| Goods from a trade                                       | The store named, or else the nearest capital, or else the nearest store, by convoy. Without any: main inventory | Refused when accepting      |
| Goods from a trade order                                 | The trading post, up to 5,000. Collected like production                                                        | Not bought                  |
| Loot and plunder                                         | Keeps, nearest first, then the main inventory. **Never warehouses**                                             | Lost                        |
| Cancelling a building, taking it down                    | Chosen store, main inventory, then stores nearest first                                                         | Refused: make room first    |
| Materials of an interrupted repair, returned offers      | Main inventory; for offers the store they came from first                                                       | Goes over the limit         |
| Materials [bought for an order](#buying-what-is-missing) | Main inventory, and used up at once                                                                             | Limit does not count        |

"Room" is what is free minus what convoys are already bringing, and minus the limit per item if the player set one.

### Buying what is missing

If a construction or research lacks goods, the market can fill the gap:

1. The server finds what is missing **in the stores that would pay**. With a chosen store, goods elsewhere don't count.
2. It needs a working bank, all of it on sale, and coins in the paying accounts for the goods **and** the coins in the cost.
3. The first answer is `CAN_BUY_MATERIALS` with the price. The client asks the player, and repeats the order with `maxCoins`.
4. Purchase and order happen in one turn. If the price has risen above `maxCoins`, the question is asked again.

Not for repairs.

### Trade between players, step by step

1. **Offer:** goods, units and coins move from the seller into an escrow account of the offer. Both posts must work at the time they are needed: the seller's to offer, both to accept.
2. **Accept:** room is checked at the buyer's and the seller's store. The coins asked for go from the buyer's paying accounts through escrow to the seller, and offered coins to the buyer.
   All at once.
3. **Delivery:** goods and trophies leave by convoy from the store they came from, or the nearest capital. Units march. Buildings change hands at once.
4. **Cancelled, declined, expired:** everything goes back to where it came from, without asking for room.

## The code behind it

| Question                                  | Function                                        | File                                                                                                           |
| ----------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| What does an order on the market cost?    | `quoteOrder`, `stepPrice`                       | [engine: economy/market.ts](../packages/game-engine/src/economy/market.ts)                                     |
| When do prices step?                      | `advanceMarket`                                 | [market/prices.ts](../apps/server/src/market/prices.ts)                                                        |
| Who pays for an order, or for a building? | `payForOrder`, `suppliesFor`                    | [logistics/sources.ts](../apps/server/src/logistics/sources.ts)                                                |
| Which goods are taken first?              | `payingStores`, `drawFrom`                      | [engine: economy/needs.ts](../packages/game-engine/src/economy/needs.ts)                                       |
| From and into which account?              | `payOut`, `deposit`, `preferring`               | [bank/accounts.ts](../apps/server/src/bank/accounts.ts)                                                        |
| Is there room?                            | `loadMainRoom`, `loadStoreRooms`, `requireRoom` | [logistics/space.ts](../apps/server/src/logistics/space.ts), [stock.ts](../apps/server/src/logistics/stock.ts) |
| Where does loot go?                       | `storeLoot`                                     | [logistics/loot.ts](../apps/server/src/logistics/loot.ts)                                                      |
| What goes back after a removal?           | `loadRefundPlaces`                              | [buildings/removal.ts](../apps/server/src/buildings/removal.ts)                                                |

New features must use these and not choose accounts themselves. For coins, decide between `refuse`, `lose` and `exceed` by the principle above, and add a line to the tables.
