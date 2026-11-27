# The Joint — design summary

Public overview of the game systems. Numbers match the realm source in this repo (verified against `realm/` constants and tests). For player-facing figures see [GAMEPLAY.md](GAMEPLAY.md).

## What the game is

The Joint is a shared hangout-tycoon on Gno.land **testnet Onyx** (`onyx-1`). Every player owns **one** business: a **joint** or a **farm**. Joints compete for a single town customer pool. Farms produce grain and hops. Villagers are GRC721 NFTs that can staff a joint crew. A **shop** sells a few GNOT items; most of that GNOT funds a **season pot** paid to top joints and top farms after freeze.

There is no cash-out. Centigold (“gold”) stays inside the game ledgers. Income is not promised.

## Economy model

### Units and clock

- Money inside the game: **centigold** (`Cg`). 100 cg = 1 displayed gold.
- Chain money for shop/pot: **ugnot** (1 GNOT = 1 000 000 ugnot).
- Game time: `CurrentGameHour = hourBase + (now − anchor) / SecondsPerGameHour` (default **60** real seconds per game hour; admin-tunable 10…3600).
- Catch-up on settle: at most **`MaxCatchUpHours = 24`** (joints) and **`MaxFarmCatchUpHours = 24`** (farms).

### Starting a business

| | Joint | Farm |
| --- | --- | --- |
| Start gold | `StartGoldCg = 24000` | same |
| Start stock / plots | ale stock 18 | 1 plot, 6 grain |
| Start price / crop | drink 600 cg | grain by default |
| Rep / seats | 360 / 5 | n/a |

One business per address across both roles.

### Demand and the shared pool (joints)

Formulas live in `townmath` and are applied by `town` on settle:

- **`HourCurve` / `HourCurveTable`** — relative demand by hour of day (0…23).
- **`PriceFactorBps(price, mkt)`** — menu vs market (or reference) effect; clamped roughly 0.08×…2.0×.
- **`RepFactorBps(rep)`** — reputation 0…500 maps into about 0.6×…1.4×.
- **`PoolCustomersMilli` / `PubShareMilli`** — town pool size and each joint’s thousandths share from weight.
- **Weight** uses seats, rep, crew/staff factors, and price vs **`ReferencePriceCg = 600`** (fixed so incremental town totals stay valid when the market moves).
- Town-wide elasticity uses a **weight-weighted average price** so dust joints cannot dominate the average alone.
- Daily **events** (`EventToday`) can boost demand or tax gold (`TaxBps`); seed is weak/public (see Known limits in the README).

### Market goods

Base prices at neutral supply (`GoodBaseCg`):

| Good | Base (cg) |
| --- | --- |
| Ale | 600 |
| Grain | 200 |
| Hops | 350 |
| Mead | 1100 |

- **`PriceFromSupply(base, supplyBps)`** — scarcer → dearer; supply Bps clamped.
- **`DriftSupply`** — supply drifts 2%/hour toward half of target (max 48 hours of drift math).
- Joint menu price clamp: **200…1200** cg.
- **`Brew`**: 12 grain + 3 hops → 12 ale; stock ≤ **60**.
- **`Hire`**: 12 000 cg once (barmaid); gold destroyed / scored as cost.

### Town Farm

Realm market maker for grain and hops:

| Param | Value |
| --- | --- |
| Sell to joints start | `TownFarmSellBps = 13000` (130%) |
| Sell ramp top | `TownFarmSellMaxBps = 20000` (200%) |
| Ramp length | `TownFarmSellRampUnits = 120` (halved on shortage days) |
| Buy from farms | `TownFarmBuyBps = 7000` (70%) |
| Per-joint buy/day | `TownFarmDailyBuyPerPlayer = 120` |
| Per-farm sell/day | `TownFarmDailyPerPlayer = 60` |
| Global farm→TF/day | `TownFarmDailyBuyGlobal = 600` |
| Max order size | `MaxBuyQty = 100` |

Farms: **`FarmStorageCap = 120`**, **`DailyFarmScoreCap = 200`**, plots ≤ **`MaxFarmPlots = 50`**. Season score for farms is **production** (harvest / related), not gold received.

### Listings

Player-to-player gold-only listings: **`ListingFeeBps = 500`** (5%) destroyed on fill. Escrow in gold; does not move GNOT or NFTs.

### Shop and seasons

| Item | Price |
| --- | --- |
| Neon | 2 GNOT |
| Floor (+3 seats once) | 5 GNOT |
| Villager pack | 3 GNOT |

Default **`PotBps = 7000`**: 70% of each shop payment to the live pot, rest treasury. Admin sets joint share of a freeze between **`MinPubPotBps`…`MaxPubPotBps`** (4000…8000); remainder to the farm board.

- **`TopN = 10`** live boards (joints and farms).
- **`PayoutBps`**: 3000, 2000, 1400, 1000, 800, 600, 450, 300, 250, 200 (must sum to 10000).
- Season length 60 seconds … 30 days. Freeze is permissionless after end. Claims are direct user calls. Short boards leave unpaid ranks’ GNOT in the realm.

### Villagers

Separate realm: GRC721 mint via shop pack; needs/moods in `townmath` / villagers. Joints assign up to **`MaxCrew = 3`**. Crew is read once per settle.

### Idle

After **`IdleAfterHours = 48`** without an owner action, a joint can be pruned from town totals (`Dormant`); it rejoins on the next own action. Farms are never dormant.

## Data layout (high level)

- **Params**: seconds/hour, pot bps, start gold, paused flag.
- **Tavern record** (avl by owner address): role, gold, inventory, stock/price/rep/seats, plots/crop, weight/carry, crew slots, season score fields, Town Farm day counters, dormant flag, listings count, …
- **Town aggregates**: joint/farm counts, total weight, price×weight totals, supply rings / snapshots for hours, leaderboards length ≤ 10.
- **Season snapshot**: frozen boards, pot splits, claim bits.
- **Villagers**: token id → owner, traits, need state.
- **Storage cost**: every stored byte locks deposit on Gno; records stay compact; loops bounded.

## Trust model

| Layer | Trust |
| --- | --- |
| Town + villagers realms | Authoritative rules and balances. Panic rolls back. |
| Shop / claim / freeze | Must be `IsUserCall()` — no MsgRun spender. |
| Account server | **Custodial for game keys** (AES-GCM). Operator with master key + DB can move testnet funds. Testnet only. |
| Browser | Signs with the released key; IndexedDB device vault is convenience, not recovery against server custody. |
| Public RPC | Availability dependency; not under this repo’s control. |
| Admin (deployer) | Pause, params, start season, treasury address. No rotation in v1. |

Gold conservation is enforced in realm accounting (create at open; destroy on hire/fees/tax). Shop GNOT is separate.

## Roadmap (honest)

Shipped for the hackathon: realms (townmath, town, villagers, townexample), Render + JSON API, account server with drip, web play loop + Three.js stage, local e2e harness.

Deferred / cut: ads; operator `ApplyBatch` layer (replaced by in-page signing); admin key rotation; max-cost slippage on `BuyGood`; sweeping unpaid pot ranks; mainnet / non-custodial login.

Post-hackathon ideas (not commitments): non-custodial wallets, stronger randomness, tuning the Town Farm ramp for larger towns, ads if still wanted.
