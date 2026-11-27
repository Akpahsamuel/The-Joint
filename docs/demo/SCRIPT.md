# Demo video script — The Joint

**Target length:** 2:30–3:00.  
**Audience:** hackathon judges (developers; not all Gno experts).  
**Tone:** plain, specific, no hype, no earnings talk.  
**Rule on camera:** say gold has no cash value; income is not promised; testnet only; demo accounts are disclosed; game clock is sped up.

Record at **1920×1080**. Prefer the live web app + gnoweb after Onyx deploy. If the network stalls, cut to the pre-recorded local fallback (below).

---

## Pre-recording checklist

| Check | Done |
| --- | --- |
| Browser profile clean (no personal tabs, bookmarks bar hidden) | |
| Window **1920×1080**, zoom 100%, OS theme stable | |
| Notifications / Focus mode off; mic levels OK | |
| Onyx deploy live; README “Try it” links work | |
| Account server up; drip funder above floor | |
| Demo accounts funded (joint A/B, farm C/D) — see `scripts/demo/NOTES.md` | |
| Admin set `SecondsPerGameHour` to **10** (or keep 10 from demo-data) | |
| Season started; pot has a visible balance after a neon buy | |
| Joint A has hire + crew villager; optional day-off already toggled once | |
| Block explorer / gnoweb tab ready for shop tx hash | |
| Fallback: local `E2E_OK` or demo-rehearsal screen recording on disk | |

**Admin clock command (owner, after deploy):**

```bash
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
export KEYNAME=<admin> NS=<ns> VER=v1 CHAINID=onyx-1
export REMOTE=https://rpc.onyx.testnets.gno.land:443 MODE=broadcast
export DEMO_SECONDS_PER_GAME_HOUR=10
sh scripts/demo/00-set-clock.sh
```

Narrate: “For this demo, game hours run every ten seconds — an admin setting, not hidden magic.”

---

## Shot list

### 0:00–0:10 — Hook (living joint)

| | |
| --- | --- |
| **On screen** | Landing page: the slow fly-over of the 3D city (neighbourhoods, market square, traffic, joints with their owners' signs). No slides. |
| **Clicks** | None for 5 seconds, then cut to the play view walking down a street toward Joint A. |
| **Narration** | “This is The Joint: one shared town on Gno.land testnet. Every joint and farm you see with a sign is a real player's business on chain.” |
| **Duration** | 10s |

### 0:10–0:25 — Idea + honesty

| | |
| --- | --- |
| **On screen** | Same play UI; briefly show the honesty line in the footer. |
| **Clicks** | None (or scroll to show “Gold has no cash value”). |
| **Narration** | “You run a joint or a farm. Gold is game-only — no cash-out, and income is not promised. Built solo with AI coding agents for the Gnome Tavern hackathon.” |
| **Duration** | 15s |

### 0:25–0:45 — Signup without a wallet extension

| | |
| --- | --- |
| **On screen** | Landing → **Play with a username** → create handle + password (or Google). |
| **Clicks** | `Play with a username` → fill handle/password → `Create account`. Wait for drip. |
| **Narration** | “No wallet extension. You pick a handle; the account server holds an encrypted game key and drips starter testnet GNOT so you can play.” |
| **Duration** | 20s |
| **Note** | Prefer a fresh throwaway handle for the take. Disclose custody is intentional for the hackathon. |

### 0:45–1:05 — Create a joint, walk the city

| | |
| --- | --- |
| **On screen** | Play → **Open a joint** → “Done on chain” → a new building with your name appears on a busy street and you stand at its door (yellow “You” marker). Walk a few steps with W A S D, open the map (M), click the market square to walk there. |
| **Clicks** | Open a joint; keys W A S D; M; click on the map. |
| **Narration** | “Opening a joint writes it on chain, and the city gives it a building with your sign. You walk the town; the map shows every neighbourhood, joint and farm.” |
| **Duration** | 20s |
| **Then** | Walk back to your door, press **E**: the inside of your joint opens with the live market prices on the chalkboard and your crew behind the counter. |

### 1:05–1:25 — World moving (clock, customers, event, market)

| | |
| --- | --- |
| **On screen** | Town / Market panels: game hour ticking (sped up), event name, grain/hops prices; optional gnoweb `api/town`. |
| **Clicks** | Market tab; or open gnoweb Render `api/town` in a second window. **Settle now** once so hours catch up. |
| **Narration** | “There is no background loop. Settle catches up to twenty-four game hours with integer formulas. The clock here is sped up to ten seconds per game hour so you can see a day move.” |
| **Duration** | 20s |

### 1:25–1:40 — Hire

| | |
| --- | --- |
| **On screen** | Hire staff → gold drops by 120.00; status Done. |
| **Clicks** | Hire staff. |
| **Narration** | “Hire costs twelve thousand centigold, once — paid from the joint’s gold.” |
| **Duration** | 15s |

### 1:40–2:00 — Villager crew + day off

| | |
| --- | --- |
| **On screen** | Crew tab: assigned villager id; Day off action; or gnoweb villager page. |
| **Clicks** | Crew → show assigned villager → Day off (or show state already set by demo-data). |
| **Narration** | “Villagers are GRC721 collectibles. Up to three on a crew. A day off rests a crew member — needs and moods feed the same settle math.” |
| **Duration** | 20s |
| **Prep** | Use demo-data mint/assign, or buy a **pack** (3 GNOT) on camera if time allows. |

### 2:00–2:15 — Town Farm + shared market

| | |
| --- | --- |
| **On screen** | Buy grain (Town Farm) and/or second window with farm demo account selling; market prices. |
| **Clicks** | Buy good / show Market; cut to farm settle if pre-seeded. |
| **Narration** | “Joints and farms share one market. The Town Farm sells grain and hops on a per-buyer price ramp, and farms sell back at seventy percent of market — within daily caps.” |
| **Duration** | 15s |

### 2:15–2:35 — Season pot + leaderboards + shop tx

| | |
| --- | --- |
| **On screen** | Season / Shop: neon **2 GNOT** → confirm Done; switch to gnoweb or explorer showing the tx; pot balance; Top joints. |
| **Clicks** | Buy neon (or pack). Copy tx hash → paste in explorer/gnoweb. Open Season / leaderboard. |
| **Narration** | “Shop sales in GNOT fund the season pot — default seventy percent. Top joints and farms claim after freeze. Here is the real shop transaction on the explorer.” |
| **Duration** | 20s |

### 2:35–2:50 — What is on-chain

| | |
| --- | --- |
| **On screen** | gnoweb: town Render home, `townexample` page; terminal clip of `gno test ./realm/...` ok lines (pre-recorded OK). |
| **Clicks** | Browse Render pages; flash test output. |
| **Narration** | “Truth is on-chain: townmath formulas, the town realm, villagers, and a small adoption example realm. Two hundred-plus realm tests plus server and web suites.” |
| **Duration** | 15s |

### 2:50–3:00 — Close

| | |
| --- | --- |
| **On screen** | README or landing with honesty line; repo URL. |
| **Clicks** | None. |
| **Narration** | “Testnet only. Gold has no cash value. Income is not promised. Repo and try-it links are in the README — thanks for watching.” |
| **Duration** | 10s |

**Total ≈ 3:00.** If over time, cut signup detail (0:25–0:45 → 10s) and market (2:00–2:15 → 8s).

---

## Fallback if the network is slow

1. **Pre-record** a clean local pass: `bash web/tests/e2e/run.sh` UI + `bash scripts/demo/rehearse-local.sh` gnoweb/Render queries on gnodev; edit into the live take at stall points.
2. **Reduced path (≈90s):** hook → create joint → settle (sped-up clock) → shop neon + explorer → Render + honesty close. Skip signup, crew, and farm if RPC crawls.
3. **Still say:** which segments are live Onyx vs local rehearsal; never invent player counts.

---

## Demo-data before recording

```bash
# After Onyx deploy — owner only, MODE=simulate then broadcast
export NS=... VER=v1 CHAINID=onyx-1 REMOTE=https://rpc.onyx.testnets.gno.land:443
export ADMIN_KEY=... PUB_A_KEY=... PUB_B_KEY=... FARM_C_KEY=... FARM_D_KEY=...
export MODE=simulate DEMO_RUN=1
sh scripts/demo/run-sequence.sh   # review plan + simulate
export MODE=broadcast
sh scripts/demo/run-sequence.sh   # password prompts; no password on CLI
```

Disclose: businesses from **throwaway demo accounts**. Clock **10 s / game hour** is intentional.
