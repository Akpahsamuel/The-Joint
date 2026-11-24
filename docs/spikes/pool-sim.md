# Pool economy simulation (v3 Task 9) and the GO/NO-GO decision

Run 2026-11-24 with `gno test ./realm/tests/townmath -run TestPoolEconomySim -v` (commit 69a8d05). N identical pubs: price 600 cg = market 600, rep 360, seats 5, staff 10000, ad 10000, stock unlimited; 5 consecutive days, the 5th is reported; per-pub carry of fractional customers. `k` selects the pool exponent (1 -> N^0.5, 2 -> N^0.75, 3 -> N^0.875), `scale` is PoolScaleBps. pubGold = revenue per pub per day in gold; townGold = N * pubGold. One pub's numbers represent all N because pubs are identical.

```
SIM N=1 k=1 scale=10000 pubGold=660.00 townGold=660.00 capHours=4 lostCust=17 custPerPub=127
SIM N=10 k=1 scale=10000 pubGold=240.00 townGold=2400.00 capHours=0 lostCust=0 custPerPub=40
SIM N=100 k=1 scale=10000 pubGold=78.00 townGold=7800.00 capHours=0 lostCust=0 custPerPub=13
SIM N=1000 k=1 scale=10000 pubGold=24.00 townGold=24000.00 capHours=0 lostCust=0 custPerPub=4
SIM N=1 k=1 scale=20000 pubGold=960.00 townGold=960.00 capHours=12 lostCust=94 custPerPub=254
SIM N=10 k=1 scale=20000 pubGold=480.00 townGold=4800.00 capHours=2 lostCust=0 custPerPub=80
SIM N=100 k=1 scale=20000 pubGold=156.00 townGold=15600.00 capHours=0 lostCust=0 custPerPub=26
SIM N=1000 k=1 scale=20000 pubGold=48.00 townGold=48000.00 capHours=0 lostCust=0 custPerPub=8
SIM N=1 k=2 scale=10000 pubGold=660.00 townGold=660.00 capHours=4 lostCust=17 custPerPub=127
SIM N=10 k=2 scale=10000 pubGold=432.00 townGold=4320.00 capHours=0 lostCust=0 custPerPub=72
SIM N=100 k=2 scale=10000 pubGold=240.00 townGold=24000.00 capHours=0 lostCust=0 custPerPub=40
SIM N=1000 k=2 scale=10000 pubGold=132.00 townGold=132000.00 capHours=0 lostCust=0 custPerPub=22
SIM N=1 k=2 scale=20000 pubGold=960.00 townGold=960.00 capHours=12 lostCust=94 custPerPub=254
SIM N=10 k=2 scale=20000 pubGold=714.00 townGold=7140.00 capHours=5 lostCust=24 custPerPub=143
SIM N=100 k=2 scale=20000 pubGold=480.00 townGold=48000.00 capHours=2 lostCust=0 custPerPub=80
SIM N=1000 k=2 scale=20000 pubGold=270.00 townGold=270000.00 capHours=0 lostCust=0 custPerPub=45
SIM N=1 k=3 scale=10000 pubGold=660.00 townGold=660.00 capHours=4 lostCust=17 custPerPub=127
SIM N=10 k=3 scale=10000 pubGold=546.00 townGold=5460.00 capHours=3 lostCust=4 custPerPub=95
SIM N=100 k=3 scale=10000 pubGold=432.00 townGold=43200.00 capHours=0 lostCust=0 custPerPub=72
SIM N=1000 k=3 scale=10000 pubGold=318.00 townGold=318000.00 capHours=0 lostCust=0 custPerPub=53
SIM N=1 k=3 scale=20000 pubGold=960.00 townGold=960.00 capHours=12 lostCust=94 custPerPub=254
SIM N=10 k=3 scale=20000 pubGold=834.00 townGold=8340.00 capHours=6 lostCust=51 custPerPub=190
SIM N=100 k=3 scale=20000 pubGold=714.00 townGold=71400.00 capHours=5 lostCust=24 custPerPub=143
SIM N=1000 k=3 scale=20000 pubGold=594.00 townGold=594000.00 capHours=4 lostCust=0 custPerPub=99 (pool clamp hit in 4 hours: understates demand)
NOCARRY k=2 scale=10000 (demand floored per hour):
N=1    pubGold=660 custPerPub=127  (with carry 127, deleted 0)
N=10   pubGold=366 custPerPub=61   (with carry 72, deleted 11)
N=100  pubGold=168 custPerPub=28   (with carry 40, deleted 12)
N=1000 pubGold=78  custPerPub=13   (with carry 22, deleted 9)
```

Invariants asserted and held: no negative values; N * share <= pool in every hour for every row; per-pub revenue never increases and town revenue never decreases as N grows (all six k/scale pairs, also without carry).

## GO/NO-GO against the plan's criteria
(a) per-pub revenue at N=1000 >= 25% of N=10; (b) per-pub revenue at N=1 <= 3x N=10; (c) town revenue at N=1000 < 100x town revenue at N=10; (d) carry justified.
- k=1 fails (a) (10% for both scales).
- k=2 scale 10000: (a) 30.6%, (b) 1.53x, (c) 30.6x: PASS. k=2 scale 20000: 37.8%, 1.34x, 37.8x: PASS.
- k=3 scale 10000: 58%, 1.21x, 58x: PASS. k=3 scale 20000: 71%, 1.15x, 71x: PASS but hits the pool clamp.
- (d) carry: flooring deletes 15% (N=10), 30% (N=100) and 41% (N=1000) of customers. The carry is REQUIRED.

**Decision: GO on the shared pool.** Defaults: k = 2 (N^0.75, as the v3 text says) and scale = 10000. Rationale: it passes all criteria, never touches the clamp, and matches the owner's stated exponent; k=3 is closer to linear (a weaker "gentle shrink") and scale 20000 only matters for tiny towns where the seat cap already binds. Make k and scale realm parameters within fixed bounds so they can be tuned without a redeploy (k in 1..3, scale in 5000..30000).

## Reviewer's caveat (independent Python model reproduced the rows exactly)
"5th day reported" is not a steady-state average when a day's milli total is not a multiple of 1000: the carry makes whole customers per day alternate (N=10: 71, 71, 72, 71, 72; N=1000: 22, 23, 22, 23, 22). So every figure is +/- 1 customer per pub per day (N=10 true average about 428 gold vs 432 reported; N=1000 about 136 vs 132). The decision percentages move by about 1 point (criterion (a) at k=2 scale=10000 is 30.6% reported, about 31.7% on averages). No GO/NO-GO result changes.

## What this simulation does NOT show (do not over-read it)
- Identical pubs only. Price competition, reputation differences, ads and staff change the slice but not the pool; balance between pubs is untested.
- No costs: ingredient prices, wages, hire costs, ad spend and Town Farm trades are not simulated, so net income and the inflation check (gold created by customers and Town Farm buys vs gold destroyed by ads, fees and the Town Farm's sell spread) are NOT yet shown. A gold-flow model is still required before the economy is called balanced.
- Day length: with 60 s per game hour a pub earns ~432 gold per 24-minute game day at N=10. Speed is a parameter; the numbers scale with it.
- PoolPowMilli is not strictly monotone at consecutive n beyond ~10,000 pubs (k=2) or ~2,700 (k=3): irrelevant at expected sizes.
