# The Joint — player guide

One page of exact numbers from the realm. Verified against `realm/r/joint/town` and `realm/p/joint/townmath` (and their tests) on 2026-11-26 unless noted.

## Before you play

- Testnet only (Onyx, `onyx-1`).
- Gold has **no cash value**. Income is **not** promised.
- The web account server **holds your game key** (encrypted). Prefer a throwaway mindset.

## Open a business

- **One** joint **or** farm per address.
- **Start gold:** 24 000 centigold (240.00 gold) — `StartGoldCg`.
- **Default clock:** 60 real seconds per game hour (admin can change).

### Joint start

| Field | Value |
| --- | --- |
| Ale stock | 18 |
| Drink price | 600 cg |
| Reputation | 360 |
| Seats | 5 |

### Farm start

| Field | Value |
| --- | --- |
| Plots | 1 (max 50) |
| Grain on hand | 6 |
| Default crop | grain |

## Prices and brewing (joints)

| Action | Rule |
| --- | --- |
| Set drink price | 200…1200 cg |
| Hire staff | 12 000 cg, once |
| Brew | 12 grain + 3 hops → 12 ale |
| Max ale stock | 60 |

Reference price used in weight math: **600 cg** (fixed).

## Market goods (base prices)

| Good | Base cg at neutral supply |
| --- | --- |
| Ale | 600 |
| Grain | 200 |
| Hops | 350 |
| Mead | 1100 |

Actual prices move with supply (`PriceFromSupply`). Max inventory per good per business: **1000**. Max Town Farm buy qty per call: **100**.

## Town Farm

| Direction | Rate |
| --- | --- |
| Joint buys from TF | from **130%** of market toward **200%** as *that joint* buys more today (ramp over **120** units; ramp halved on shortage days) |
| Farm sells to TF | **70%** of market |
| Per-joint buy cap / day | 120 |
| Per-farm sell cap / day | 60 |
| Global farm→TF / day | 600 |
| Farm storage cap / good | 120 |
| Farm season score / day | at most **200** |

## Listings

Gold-only player market. **5%** fee burned on purchase (`ListingFeeBps = 500`).

## Villagers and crew

- Buy a **pack** in the shop (3 GNOT) to mint a villager NFT.
- A joint crew holds up to **3** villagers (`MaxCrew`).
- Crew mood/traits affect settle; needs tick with the same lazy time model.

## Shop (GNOT)

| Item | Price | Effect |
| --- | --- | --- |
| Neon | **2 GNOT** | décor / shop item |
| Floor | **5 GNOT** | +3 seats once per joint |
| Pack | **3 GNOT** | mint villager |

Default: **70%** of each payment to the live season pot (`PotBps = 7000`), rest treasury.

## Seasons and the pot

- Admin starts a season (1 minute … 30 days).
- After end, anyone may **freeze**. Winners **claim** (direct wallet call).
- Two boards, each top **10**: joints (season profit / score rules in realm) and farms (**production**, not gold income).
- Rank shares of each board’s pot: **30%, 20%, 14%, 10%, 8%, 6%, 4.5%, 3%, 2.5%, 2%**.
- If fewer than 10 winners, unpaid ranks’ GNOT **stays in the realm**.

## Time and catch-up

- Settling applies at most **24** missed game hours.
- Joints idle **48** game hours can drop out of the town pool until you act again.

## Gas tip

Full-crew **Settle** on a grown town package needs about **27M** gas-wanted. If a settle fails with out-of-gas, raise gas-wanted.

## Could not verify here

- Live Onyx gnoweb URLs and deployed package paths — **not filled** (pre-deploy).
- Exact on-chain gas for your specific settle on Onyx — measured in the test VM / local spikes; use ≥27M and simulate before relying on a figure.
- Adena extension flows — this build signs **in-page** without Adena; Adena notes in older spikes were not re-tested for this docs pass.
