# Demo accounts (disclose)

These scripts seed a **small, honest** town for the video. They do **not** simulate traffic or invent many wallets.

## Rules

- Create **separate throwaway keys** in your own keybase. Never use your main wallet key as a demo pub/farm.
- Fund each demo address on Onyx with a few GNOT (create + settle + optional shop).
- In the video or README notes, say: “These businesses were opened with throwaway demo accounts for the recording.”
- Do **not** claim organic player activity you did not have.
- `SecondsPerGameHour=10` is an **admin demo setting**. Say so on camera: “Game time is sped up for the demo.”

## Suggested cast (4 accounts + admin)

| Role | Key name (example) | Actions |
| --- | --- | --- |
| Admin | your deployer / town Admin | `00-set-clock`, `01-start-season`, `20-mint-villager` |
| Pub A | `demo-pub-a` | create pub “Amber Arms”, price 450, hire, buy grain, pack/neon, settle, crew |
| Pub B | `demo-pub-b` | create pub “Copper Cup”, price 750, settle |
| Farm C | `demo-farm-c` | create farm “River Plots”, settle, sell grain |
| Farm D | `demo-farm-d` | create farm “Hill Hops”, SetCrop hops, settle |

## Cost sketch (order of magnitude, local measures)

| Action | Gas wanted (script) | Rough fee @ 1 ugnot/1000 gas | Storage |
| --- | --- | --- | --- |
| CreateTavern / CreateFarm | 40M | ~0.04 GNOT | ~0.3–0.4 GNOT deposit |
| SetPrice / Hire / BuyGood | 40M | ~0.04 GNOT | small |
| Settle (full crew, 24h) | **27M** | ~0.027 GNOT | small |
| BuyItem neon (2 GNOT send) | 40M + **2 GNOT** | fee + item | item state |
| BuyItem pack (3 GNOT) | 40M + **3 GNOT** | fee + item | villager NFT deposit |

Exact gas/storage: run with `MODE=simulate` first, then `MODE=broadcast`. Scripts append rows to `RESULTS_FILE` when set.

## Owner sequence

See `run-sequence.sh` (prints the table of steps). Rehearse with `rehearse-local.sh` on gnodev only.

## Local rehearsal (2026-11-27, gnodev, throwaway keys)

`bash scripts/demo/rehearse-local.sh` completed with **DEMO_FAILS=3** on the first full pass: mint/assign/day-off hit a shell quoting bug (fixed in `20-mint-villager.sh` afterward). All other steps **rc=0**. gnodev was stopped by the script trap.

| step | gas used | storage |
| --- | --- | --- |
| SetSecondsPerGameHour(10) | 6,545,526 | 6 |
| StartSeason | 12,562,151 | 48 |
| CreateTavern ×2 | ~10.0M / ~10.2M | ~4609 / ~5563 |
| SetPrice ×2 | ~11.6M / ~11.2M | 48 / 36 |
| Hire | 11,112,723 | 6 |
| CreateFarm ×2 | ~8.75M / ~8.80M | ~5558 / ~5568 |
| SetCrop | 9,773,070 | 66 |
| BuyGood | 17,705,467 | 82 |
| Settle (farm) | 11,340,456 | 100 |
| SellGood | 11,545,060 | 6 |
| BuyItem neon | 8,936,131 | 12 |
| Settle ×3 | ~14.5M / ~15.5M / ~11.3M | varies |

After demo `api/town`: `secondsPerGameHour=10`, `pubs=2`, `farms=2`, `potUgnot=1400000` (70% of 2 GNOT neon), `townFarm.sold=10`, `bought=5`, season active, event `rival`.

**Re-run** `bash scripts/demo/rehearse-local.sh` once before recording to confirm mint/crew after the fix.
