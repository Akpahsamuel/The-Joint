# The Joint

A living hangout-tycoon on Gno.land testnet (Onyx, `onyx-1`): one shared town, joints and farms, GRC721 villagers, and a season pot funded by GNOT shop sales.

![Landing: a fly-over of the live 3D city, with sign-in on the right](docs/img/01-landing.png)

![Playing: walk the city, your joint has your name on the sign, the counter panel runs it](docs/img/03-play.png)

![Town map: neighbourhoods, joints, farms and the market square](docs/img/04-map.png)

![Inside your joint: live market prices on the chalkboard, crew behind the counter](docs/img/05-inside.png)

## What is it

The Joint is a shared-economy game where every player runs one business in the same town: a joint that sells drinks, or a farm that grows grain and hops. Customers come from one town-wide pool. Villagers are on-chain collectibles you can put on a joint crew. Shop sales in GNOT feed a season pot paid to the top joints and farms. Gold is in-game only. You play it by walking a 3D city: neighbourhoods, roads, a market square, homes, hotels, shops and traffic, where every real joint and farm on the chain is a building with its owner's sign. Walk up to a door and press E to go in. Built by one person with AI coding agents for the Gnome Tavern hackathon.

## Why Gno

- **On-chain truth.** Joints, farms, market supply, seasons, shop sales, and the pot live in the town realm. Villagers are a GRC721 realm with traits and needs.
- **Lazy simulation.** There is no background loop. Any touch (settle, price change, brew, hire, …) catches up elapsed game hours with pure deterministic integer formulas, capped at 24 hours (`MaxCatchUpHours`).
- **Shared math package.** `p/…/townmath` holds the formulas (demand, pool shares, harvest, season payouts). The same code path is what tests assert.
- **GNOT shop and pot.** Neon sign (2 GNOT), floor upgrade (5 GNOT), and villager pack (3 GNOT) split into the live season pot and a treasury. Winners claim after freeze.
- **Readable pages.** The town realm `Render`s human pages and machine `api/…` JSON for the web app.
- **Adoption example.** `r/…/townexample` shows how another realm can call into town (read / adopt patterns for hackathon reviewers).

Package paths in this repo use the `joint` namespace for local work. On Onyx the owner deploys under their address namespace (see `docs/deploy/RUNBOOK.md`).

## Try it

Live on the Gno.land Onyx testnet (`onyx-1`).

- **Town on gnoweb:** https://onyx.testnets.gno.land/r/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/jointv1
- **Villagers on gnoweb:** https://onyx.testnets.gno.land/r/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/villagersv1
- **Adoption example:** https://onyx.testnets.gno.land/r/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/jointexamplev1
- **Shared formulas:** https://onyx.testnets.gno.land/p/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/townmath
- **Web app:** `<!-- OWNER: fill after deploy -->`
- **Demo video:** `<!-- OWNER: fill after record — DoraHacks / YouTube / etc. -->`

Until those are filled, run locally (commands below) or open the screenshots above.

## How the game works

**Joints and farms.** You open one business per address: a joint (sells ale) or a farm (grows grain or hops). Starting gold is 24 000 centigold (240.00 gold). Joints start with stock, a drink price of 600 cg, reputation 360, and 5 seats. Farms start with 1 plot and 6 grain.

**Shared customer pool.** Every active joint pulls from one town pool. Your share depends on weight (seats, reputation, price vs a fixed **reference price of 600 cg**, crew bonuses). Town-wide prices use a **weight-weighted** average so dust joints cannot starve the pool by themselves. Demand also follows an hour-of-day curve.

**Prices and brewing.** Drink price must stay between 200 and 1200 cg. Brew turns 12 grain + 3 hops into 12 ale (stock capped at 60). You can buy grain/hops from the Town Farm (capped) or from player listings (5% fee burned).

**Town Farm.** The realm sells grain and hops to joints at a premium that starts at 130% of market and ramps toward 200% as that joint buys more that day (120-unit ramp; half ramp on shortage days). Farms sell to it at 70% of market, within daily caps. Global buy-side cap for farms selling in: 600 units/day.

**Villagers and crews.** Shop packs mint GRC721 villagers. A joint can seat up to 3 crew members. Mood and traits affect settle. Crew actions are gold-only on the town side; NFT transfers stay with the player’s key.

**Seasons and the pot.** Admin starts a season. Shop GNOT sales fund the live pot (default 70% of each sale to the pot). Anyone can freeze after the end time. Top 10 joints and top 10 farms (farms scored by production, not gold) claim fixed payout ranks (30%, 20%, … down to 2% of their board’s pot share). Short boards leave unpaid rank shares in the realm (accepted v1 behaviour).

**What is not promised.** Gold has no cash value and cannot be cashed out or transferred off the game books. Income is not promised. There are no referral rewards. This is a testnet hackathon game.

## Architecture

![Architecture diagram](docs/img/architecture.svg)

```
Browser (web/)  --login/drip-->  Account server (server/)
      |                                 |
      |  signed MsgCall                 | holds AES-GCM keyBlob
      v                                 v
                 Onyx chain
   p/…/townmath   r/…/town   r/…/villagers   r/…/townexample
```

| Piece | Role |
| --- | --- |
| `realm/p/joint/townmath` | Pure formulas: pool, demand, harvest, season payouts |
| `realm/r/joint/town` | Joints, market, Town Farm, listings, shop, seasons, Render |
| `realm/r/joint/villagers` | GRC721 villagers + needs |
| `realm/r/joint/townexample` | Small adoption / integration example realm |
| `web/` | Vite + TypeScript + Three.js: the walkable city, the joint interior, the counter panel; in-page signing |
| `server/` | Account + drip: email/password or Google, encrypted key custody |

**Design decisions (short):**

- **Lazy settlement.** No ticking loop. Settle (and other touches) apply up to 24 game hours with day-boundary event/tax splits.
- **Fixed reference price + weight-weighted elasticity.** Joint weight uses `ReferencePriceCg = 600`, not the moving town average, so incremental totals stay coherent; pool elasticity uses a weight-weighted average price.
- **Conservation of gold.** Centigold is created only at business open (start gold) and destroyed on fees/hire/tax paths tracked by gold-flow counters; shop uses GNOT, not gold.
- **Bounded loops.** Catch-up, leaderboards (`TopN = 10`), crew (`MaxCrew = 3`), farm plots (`MaxFarmPlots = 50`), Render pagination (1..50) are hard-capped.
- **Direct-call-only for money.** Shop buy, freeze/claim, and other `IsUserCall()` gates refuse MsgRun / realm callers so a scripted intermediate cannot spend attached GNOT as the user.

## Run it locally

Toolchain: **gno / gnokey / gnodev v1.8.0**. The release binaries bake a wrong `GNOROOT`; always:

```bash
# Install source once (if needed):
# git clone --depth 1 --branch v1.8.0 https://github.com/gnolang/gno.git ~/.gno/src/gno
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
```

**Realm tests** (from repo root; verified 2026-11-26):

```bash
gno test ./realm/...
# ok  ./realm/tests/townexample   (~2.7s)
# ok  ./realm/tests/villagers     (~2.8s)
# ok  ./realm/tests/townmath      (~3.4s)
# ok  ./realm/tests/town          (~6.6s)
```

Per-suite PASS counts from `gno test … -v` the same day: **townmath 66**, **town 190**, **villagers 17**, **townexample 2**.

**Account server tests:**

```bash
cd server && go test ./tests -count=1
# ok  thejoint/server/tests  (~7–8s) — 32 PASS
```

**Web unit tests:**

```bash
cd web && npm install && npm test
# Test Files  6 passed | Tests  29 passed
```

**Local chain (manual explore):**

```bash
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
# From a workspace dir that has gnowork.toml (repo root has one):
gnodev .
# gnoweb typically at http://localhost:8888 — not re-verified in this docs pass
```

**Account server + web (dev):** see `server/README.md` and `web/README.md`. For UI-only:

```bash
cd web && VITE_USE_MOCK_ACCOUNT=1 npm run dev
# http://127.0.0.1:5173/
```

**End-to-end (gnodev + account server + Playwright):**

```bash
bash web/tests/e2e/run.sh
# Verified 2026-11-26: prints E2E_OK (signup → drip → create joint → hire → set price → settle → reload → logout/login).
# Headless Chrome may log WebGL context errors; the chain steps still pass. For screenshots, launch Chrome with --use-angle=swiftshader.
```

Uses throwaway keys only; never talks to Onyx.

Deploy to Onyx is owner-signed only (`docs/deploy/RUNBOOK.md`). Agents do not broadcast.

## Tests

| Suite | Command | Result (2026-11-26) |
| --- | --- | --- |
| townmath | `gno test ./realm/tests/townmath -v` | 66 PASS |
| town | `gno test ./realm/tests/town -v` | 190 PASS |
| villagers | `gno test ./realm/tests/villagers -v` | 17 PASS |
| townexample | `gno test ./realm/tests/townexample -v` | 2 PASS |
| account server | `cd server && go test ./tests -count=1` | 32 PASS (~7.6s) |
| web unit | `cd web && npm test` | 29 PASS (6 files) |

Realm production packages under `realm/p` and `realm/r` have no colocated tests; all Gno tests live in `realm/tests/`.

## Security and custody

Honest model for this hackathon build:

- The **account server holds each player’s game key**, AES-GCM encrypted at rest with `ACCOUNT_MASTER_KEY`. After login (argon2id password or Google OIDC + PKCE) it returns the key blob so the browser can sign.
- Anyone with the master key and the database **can decrypt every key and move that player’s testnet funds**. That is intentional for friction-free login. **Testnet only.** Do not reuse this for mainnet or valuable funds.
- Protections in place: argon2id passwords, AES-GCM key blobs, signup proof-of-work, per-IP / daily drip caps, CORS lock to one origin, strict CSP on the web app, httpOnly session cookies (+ Bearer for plain HTTP).
- Shop / claim / freeze require a **direct user call** (`IsUserCall`). Gold is not transferable as a cash-out.
- There is **no admin key rotation** in v1: losing the deployer key means params/pause cannot change. Confirm `Admin()` after deploy.

## Known limits

- **Settle gas.** Full-crew settles need about **27M gas-wanted** (raised when the town package grew). UI / Adena must pass at least that.
- **Dust joints and sybil.** One business per address still allows many cheap joints; dust can fill early leaderboards; multi-address players can bypass per-player Town Farm ramps (bounded by create cost + start gold).
- **Town Farm ramp.** A single 100-unit order stays at the 130% floor; the ramp bites on units 101–120 or smaller stepped buys. Live ramp top is hard to hit in tests once start gold runs out.
- **Unpaid payout ranks.** If a board has fewer than 10 winners, GNOT for empty ranks stays in the realm (accepted for v1; no silent sweep).
- **Farm daily score cap** (`DailyFarmScoreCap = 200`) limits season score growth per game day.
- **Idle prune.** Joints idle **48 game hours** leave town totals (dormant) until the owner acts again.
- **Weak randomness.** Daily event seed and pack mint seed mix public chain data; a caller can bias them by choosing the block. Cosmetic / pack traits only — not secure randomness.
- **Pause clock.** Pause does not freeze the game clock; the first settle after unpause can credit up to 24 paused hours.
- **BuyGood slippage.** No max-cost guard; grain price can move between read and execution (up to ~1.8× in supply math).
- **Listings vs storage.** Player listings can bypass the farm storage cap of 120 until cancel returns inventory (up to `MaxInv = 1000`).
- **Public RPC.** The web app depends on the public Onyx RPC; outages block play.
- **No operator batch layer** in this build (dropped for in-page signing). Direct calls only.
- **Ads** deferred / not shipped.

## Rules and honesty

- Gold has **no cash value**, cannot be cashed out, and is not a transferable payment token.
- **Income is not promised.** Season pot payouts are GNOT from shop sales and a treasury split — not earnings advice.
- **No referral rewards** and no feature that pays many wallets per person.
- **Not affiliated with or endorsed by Gno.land.** The project name deliberately avoids a “Gno” prefix (hackathon rule).
- Built for the **Gnome Tavern** hackathon on **testnet Onyx** (`onyx-1`).
- Follow DoraHacks / hackathon rules on team-funded wallets and fresh-wallet requirements as published for the event.

## Credits and licenses

Art and game code in this repository are **original**. No EA or The Sims assets, names, or catchphrases are used or shipped.

**AI-assisted development:** built by one person with AI coding agents. Humans own keys, deploys, and submission.

| Dependency | License | Where |
| --- | --- | --- |
| Three.js (`three`) | MIT | `web/` |
| Alfa Slab One font (`@fontsource/alfa-slab-one`) | SIL OFL 1.1 | `web/` (self-hosted) |
| Atkinson Hyperlegible Next font (`@fontsource/atkinson-hyperlegible-next`) | SIL OFL 1.1 | `web/` (self-hosted) |
| `@gnolang/gno-js-client` | Apache-2.0 | `web/` |
| `@gnolang/tm2-js-client` | Apache-2.0 | `web/` |
| `buffer` | MIT | `web/` |
| Vite / Vitest / TypeScript / jsdom | MIT / Apache-2.0 (TS) | `web/` (dev) |
| `playwright-core` | Apache-2.0 | `web/` (dev/e2e) |
| `golang.org/x/crypto` | MIT | `server/` (argon2, etc.) |
| `modernc.org/sqlite` | MIT | `server/` |
| `github.com/gnolang/gno` | see upstream `LICENSE.md` | `server/` client bits |
| Gno stdlibs / `grc721` / `avl` / `ownable` | per Gno.land examples | on-chain imports |

Third-party use must keep their notices. Check upstream before shipping new assets.

## License

MIT — see [`LICENSE`](LICENSE).

## More docs

- [Player guide (numbers)](docs/GAMEPLAY.md)
- [Design summary](docs/DESIGN.md)
- [Contributing](CONTRIBUTING.md)
- [Owner submission checklist](docs/CHECKLIST.md)
- [Deploy runbook](docs/deploy/RUNBOOK.md) (owner-signed)
- [Render JSON API](docs/api/render-json.md)
- [Account server](server/README.md) · [Web app](web/README.md)
