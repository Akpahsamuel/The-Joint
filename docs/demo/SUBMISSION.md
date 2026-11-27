# Submission pack — paste into the form

Fill every `<!-- OWNER: … -->` after deploy, hosting, and video upload. Keep honesty lines intact.

---

## Project name

**The Joint**

(Do not use a “Gno” prefix.)

## One-line tagline

A living hangout-tycoon on Gno.land testnet: shared town, joints and farms, GRC721 villagers, and a season pot funded by GNOT shop sales.

## Short description (~100 words)

The Joint is a shared-economy game on Gno.land testnet Onyx. Players open one joint or farm in the same town, compete for a single customer pool, and trade grain and hops through a Town Farm and player listings. Villagers are on-chain GRC721 collectibles that can staff a joint crew. A small GNOT shop funds a season pot paid to top joints and farms after freeze. The realm uses lazy settlement: no background loop—touches catch up game hours with deterministic integer formulas. A web app signs in-page after handle or Google login. Gold has no cash value; income is not promised. Built by one person with AI coding agents.

## Long description (~300 words)

The Joint puts a living hangout economy on Gno.land’s Onyx testnet. Every address owns one business—a joint that sells drinks or a farm that grows grain and hops. Customers come from one town-wide pool. A joint’s share depends on seats, reputation, crew, and price against a fixed reference, with weight-weighted elasticity so dust joints cannot starve the average alone. Farms harvest on the same lazy clock and sell to the Town Farm at a discount; joints buy ingredients on a per-buyer price ramp with daily caps.

There is no ticking background process. When a player settles (or otherwise touches state), the realm applies up to twenty-four game hours of catch-up using pure integer math from a shared `townmath` package. Villagers live in a GRC721 realm with needs and moods; up to three can join a joint crew. Shop items (neon, floor, pack) cost 2, 5, and 3 GNOT; most of each payment goes to the live season pot. After freeze, top-ten joint and farm boards claim fixed rank shares. Farms are scored by production, not gold received.

Players use a browser app without a wallet extension: signup creates a game key the account server stores encrypted and releases after login, with a starter GNOT drip for gas. That custody model is intentional for a friction-free hackathon demo and is testnet-only. Judges can also read human and JSON `Render` pages on gnoweb, including a small adoption example realm.

Technical quality rests on exported realm APIs, bounded loops, gold-flow conservation checks, direct-user gates for GNOT spend, and large automated suites (realm, Go account server, web unit and local e2e). Creativity sits in the shared pool, Town Farm ramp, dual season boards, and lazy on-chain sim. Docs and demo: public README, gameplay numbers, deploy runbook, and a short video.

**Honesty:** gold cannot be cashed out or treated as earnings; income is not promised; no referral rewards; not affiliated with or endorsed by Gno.land.

## What is built on Gno

- `p/…/townmath` — pure deterministic formulas (pool, demand, harvest, season payouts)
- `r/…/jointv1` — joints, farms, market, Town Farm, listings, shop, seasons, Render + `api/*` JSON
- `r/…/villagersv1` — GRC721 villagers with traits/needs; town integration for crews
- `r/…/jointexamplev1` — small realm showing adoption / cross-realm read patterns
- Lazy settle capped at 24 game hours; `IsUserCall` gates on shop/claim/freeze
- Deployed (when live) on **Onyx** `onyx-1` under the owner namespace

## Tech used

- Gno / gnokey / gnodev **v1.8.0**; chain **onyx-1**
- Vite, TypeScript, Three.js; `@gnolang/gno-js-client` / `tm2-js-client`
- Go account + drip server (SQLite, argon2id, AES-GCM, optional Google OIDC)
- Playwright local e2e against gnodev + account server

## Links

| Item | URL |
| --- | --- |
| Public repo | `<!-- OWNER: fill -->` |
| Web app | `<!-- OWNER: fill -->` |
| Town gnoweb | `<!-- OWNER: fill -->` |
| Villagers gnoweb | `<!-- OWNER: fill -->` |
| Adoption example | `<!-- OWNER: fill -->` |
| Demo video | `<!-- OWNER: fill -->` |
| DoraHacks submission | `<!-- OWNER: fill after submit -->` |

## How to try it in 2 minutes

1. Open the **web app** link → Play with a username (or Google) → wait for the starter drip.
2. **Open a joint** → **Settle now** (allow ~27M gas-wanted) → peek at Market / Season.
3. Optional: open **town gnoweb** Render and `api/town` for the same state as markdown/JSON.
4. Reminder: testnet funds only; the server holds game keys encrypted; gold has no cash value.

Local developers: see README “Run it locally” (`gno test ./realm/...`, `bash web/tests/e2e/run.sh`).

## Team

Solo builder, **AI-assisted** (coding agents for implementation and docs). Owner holds keys, signs Onyx deploys, records the video, and submits.

## Honest limits

- Account server **custody**: operator with master key + DB can move players’ testnet funds; testnet only.
- Settle needs about **27M** gas-wanted for full-crew catch-up.
- Demo / early towns may use **admin-sped** `SecondsPerGameHour` (e.g. 10); say so.
- Seeded **demo accounts** for the video are disclosed; not claimed as organic traffic.
- Weak public randomness for daily events and pack traits; pause does not freeze the clock; unpaid short-board pot ranks stay in the realm; ads and operator batching were cut.
- Depends on public Onyx RPC availability.

## Social copy (≤280 characters)

```
The Joint: shared joints & farms on Gno.land testnet Onyx. Lazy on-chain settle, GRC721 villagers, GNOT shop → season pot. Gold has no cash value; income not promised. Solo + AI-assisted.
<!-- OWNER: add repo or app URL -->
```
