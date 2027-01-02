# Trade and money, for players

The exact rules, formulas and admin controls are in [economy.md](../economy.md). This is what to do with them.

## Coins and accounts

- Coins are in **accounts**, never in stores. Your own account holds 250,000 and can't be robbed. Each bank adds an
  account of 10,000,000, which can.
- A bank's account is **frozen** while the bank is damaged, or while an army ordered to attack it is within 2 tiles.
- You can choose one account to pay from and receive into. Otherwise you pay from the fullest account, and receive into
  your own account first.
- A chosen account is the **only** one you pay from. If it is frozen or short, the order is refused.
- Money can be moved between your accounts at once, for free.

Where coins come from: selling to the market, museums, trades, the occasional find in a recovery centre, and robbing banks.

**Watch the ceiling.** Income that fits in no account is lost. A sale that does not fit is refused.

## The market

You need a working bank. Only raw resources and farm produce are traded, never manufactured goods.

- **Your own orders move the price.** Each commodity has a depth. Selling a _depth_ of it takes the price about half-way to
  its floor of 10%. Half of that effect fades in 12 real hours. So sell in portions through the day.
- Splitting one order into many at the same moment changes nothing.
- You pay the spread (1 to 2%) and the market tax (0.5% at first) on each order, so quick back-and-forth never pays.
- Prices drift by the day and with the season: crops are cheap and dear at different times of the year. Farm goods move
  little; crude oil moves most.
- Gold, honey and sunflowers have shallow markets. Large amounts ruin the price.
- The market has limited stock, and merchants refill it slowly.

## Trading with players

You need a working trading post, and so does the other party.

1. An offer names what you give and what you want: goods, units, buildings, trophies and coins. You can't ask for
   trophies, and an offer open to all can't ask for buildings.
2. What you offer is set aside at once. Cancelled or expired offers (24 real hours, at most 168) return it.
3. On acceptance **coins and buildings change hands at once**. Goods travel by convoy and units march, in both
   directions.
4. Neither party can attack or rob the deliveries of their own trade. **Everybody else can.** If that worries you, agree on
   a store close to the border.

You can have 20 open offers.

## Trade orders

A trading post can hold 8 standing orders to buy or sell one good at a limit price, once or repeated.

- It is posted as an offer that any player can take.
- With a working bank, the market also fills it when its price reaches your limit.
- **Sell orders** take the whole quantity from **one** store: the linked one, or the first supplying store with enough.
- **Buy orders** set the coins aside up front. What you buy arrives in the trading post itself, at most 5,000, and is
  collected from there like production.

Good uses: "sell 2,000 iron whenever the price is above 11", and "buy crude oil below 13" next to a refinery.

## The server tariff

If the admin sets one, a percentage of all your coins goes at midnight UTC each real day, from every account, frozen ones too.
Coins set aside in open offers are not counted.
