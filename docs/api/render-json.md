# The Joint — Render JSON routes

Read-only JSON for the web app via `Render("api/...")`. No state writes.
Settled-at fields on a business are whatever the last Settle left; the client may call `Settle` to refresh.

Call with `gnokey query vm/qrender -data "<pkg>:<path>"` or `GnoJSONRPCProvider.getRenderOutput(pkg, path)`.
Package path is the deployed town realm (e.g. `gno.land/r/<ns>/jointv1`).

## Conventions

- Content-Type is plain text that is a single JSON object (or array-bearing object).
- Strings are JSON-escaped (`"`, `\`, and controls).
- Money: centigold (`*Cg`) and `ugnot` are JSON numbers (`int64`). Values stay well under 2^53 in normal play; if a future field can exceed that, it will be a string and noted here.
- Lists are paginated. Page size is clamped to **1..50**.
- Unknown or malformed paths return `{"error":"<short message>"}` (never panic, never empty).
- The 27M-gas Settle hint is **not** included in any payload.

## `api/town`

Town clock, counts, today's event, market, Town Farm day totals, season snapshot, pot, treasury, shop prices.

```json
{
  "hour": 0,
  "day": 0,
  "secondsPerGameHour": 3600,
  "pubs": 0,
  "farms": 0,
  "event": { "kind": 0, "name": "none", "boostBps": 10000, "taxBps": 0 },
  "market": [
    { "id": 0, "name": "ale", "base": 600, "price": 600, "supply": 0 },
    { "id": 1, "name": "grain", "base": 200, "price": 200, "supply": 0 },
    { "id": 2, "name": "hops", "base": 350, "price": 350, "supply": 0 },
    { "id": 3, "name": "mead", "base": 1100, "price": 1100, "supply": 0 }
  ],
  "townFarm": { "day": 0, "sold": 0, "bought": 0 },
  "season": {
    "number": 0,
    "state": "none",
    "endsAt": 0,
    "potUgnot": 0,
    "pubPotUgnot": 0,
    "farmPotUgnot": 0,
    "frozen": false,
    "pubPotBps": 6000
  },
  "potUgnot": 0,
  "treasuryUgnot": 0,
  "shop": { "neon": 2000000, "floor": 5000000, "pack": 3000000 }
}
```

| field | unit / notes |
| --- | --- |
| `hour` | current game hour |
| `day` | `hour / 24` |
| `secondsPerGameHour` | wall-clock seconds per game hour |
| `pubs`, `farms` | live business counts |
| `event.kind` | townmath event kind id |
| `event.name` | `none` / `festival` / `shortage` / `rival` / `tax day` |
| `event.boostBps`, `taxBps` | basis points |
| `market[].id` | 0 ale, 1 grain, 2 hops, 3 mead |
| `market[].base`, `price` | centigold |
| `market[].supply` | units in the shared market |
| `townFarm.day` | game day of `sold` / `bought` counters |
| `townFarm.sold`, `bought` | Town Farm global units that day |
| `season.state` | `none` / `active` / `frozen` |
| `season.endsAt` | unix end (0 if none) |
| `season.potUgnot` | frozen season pot snapshot |
| `potUgnot`, `treasuryUgnot` | live ugnot |
| `shop.*` | ugnot prices for neon / floor / pack |

## `api/tavern/<address>`

One business (joint or farm). **Settled-at values only** — call `Settle` to refresh.

```json
{
  "owner": "g1...",
  "role": "joint",
  "name": "Quote\\\"Name",
  "goldCg": 24000,
  "priceCg": 600,
  "seats": 4,
  "rep": 500,
  "stock": 12,
  "inv": [12, 0, 0, 0],
  "crop": 0,
  "plots": 0,
  "storageCap": 120,
  "dormant": false,
  "hasBarmaid": false,
  "hasNeon": false,
  "hasFloor": false,
  "lastHour": 0,
  "profitTodayCg": 0,
  "seasonProfitCg": 0,
  "seasonScore": 0,
  "seasonProd": 0,
  "weight": 1000,
  "tfBought": 0,
  "tfSold": 0,
  "townFarmSellBps": 13000,
  "crew": ["", "", ""],
  "crewRestUntil": [0, 0, 0],
  "note": "settled-at values; call Settle to refresh"
}
```

| field | unit / notes |
| --- | --- |
| `role` | `joint` or `farm` |
| `goldCg`, `priceCg`, `profitTodayCg`, `seasonProfitCg` | centigold |
| `inv` | `[ale, grain, hops, mead]` units |
| `stock` | joint ale stock (legacy / brew stock) |
| `crop` | farm crop id (`0`/`CropGrain`, `1` hops) |
| `plots` | farm plots (0 on a joint) |
| `storageCap` | farm per-good cap (`FarmStorageCap`) |
| `dormant` | true when idle-pruned (joints only) |
| `weight` | joint pool weight (0 for farms) |
| `tfBought`, `tfSold` | this business's Town Farm counters for its `TFDay` |
| `townFarmSellBps` | owner's sell bps to the Town Farm |
| `crew` | up to 3 villager id strings (`""` = empty) |
| `crewRestUntil` | game hour each slot's day-off ends |
| `seasonScore` / `seasonProd` | joint score / farm production this season |
| `note` | always present; reminds client to Settle |

There is **no** on-chain `customersToday` field; use `profitTodayCg` (and client-side settle replay if needed).

Unknown address: `{"error":"no joint at this address"}`.

## `api/villager/<id>`

One villager at the **current game hour** (needs and mood are projected, not stored).

```json
{
  "id": "1",
  "owner": "g1...",
  "seed": 42,
  "job": 0,
  "jobName": "regular",
  "loyalty": 500,
  "traits": [0, 1],
  "traitNames": ["NIGHT OWL", "LOUD"],
  "needs": { "thirst": 800, "fun": 800, "energy": 800 },
  "needsAt": 0,
  "mood": 1,
  "moodName": "okay",
  "hour": 0
}
```

Unknown id: `{"error":"no such villager"}`.

## `api/villagers/<offset>/<count>`

Paginated villagers (count clamped to 50). `total` is the full mint count.

```json
{
  "offset": 0,
  "count": 50,
  "total": 3,
  "villagers": [
    {
      "id": "1",
      "owner": "g1...",
      "job": 0,
      "loyalty": 500,
      "mood": 1,
      "needs": { "thirst": 800, "fun": 800, "energy": 800 }
    }
  ]
}
```

## `api/crew/<address>`

Crew ids for the business at `address` (empty strings for empty slots). Does not require the address to own a joint; missing joint yields three empty slots.

```json
{ "owner": "g1...", "crew": ["1", "2", ""] }
```

## `api/listings/<offset>/<count>`

Open market listings (count clamped to 50).

```json
{
  "offset": 0,
  "count": 10,
  "total": 0,
  "listings": [
    {
      "id": 1,
      "seller": "g1...",
      "good": 1,
      "goodName": "grain",
      "qty": 10,
      "priceCg": 100
    }
  ]
}
```

Negative offset or a non-numeric path: `{"error":"..."}`.

## `api/top` / `api/topfarms`

Live leaderboards (at most `TopN` = 10).

```json
{
  "entries": [
    { "rank": 1, "owner": "g1...", "score": 1200 }
  ]
}
```

## `api/season`

Season snapshot only (same object as `api/town`'s `season` field).

```json
{
  "number": 1,
  "state": "active",
  "endsAt": 1730000000,
  "potUgnot": 0,
  "pubPotUgnot": 0,
  "farmPotUgnot": 0,
  "frozen": false,
  "pubPotBps": 6000
}
```

## Errors

```json
{ "error": "unknown api path" }
```

Malformed pagination, missing address/id, unknown joint/villager, and unknown `api/*` paths all use this shape.
