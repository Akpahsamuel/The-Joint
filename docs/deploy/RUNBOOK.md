# The Joint — Onyx deploy runbook

You sign every transaction. Agents prepare scripts and rehearse locally; they never use your key and never broadcast to Onyx.

**Product name:** The Joint (not a Gno-prefixed name). Gold is non-cashable; income is not promised.

## What you need

| Item | Value |
| --- | --- |
| Toolchain | gno / gnokey / gnodev **v1.8.0** |
| PATH / GNOROOT | `export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"` |
| Chain | `onyx-1` |
| RPC | `https://rpc.onyx.testnets.gno.land:443` |
| Owner address (public) | `g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3` |
| Namespace `NS` | same as owner address (lowercase) |
| Version suffix | `v1` → paths end in `townmath`, `villagersv1`, `jointv1`, `jointexamplev1` |
| Wallet balance | about **300 GNOT**; a full deploy locks about **31+ GNOT** |
| Gas price | 1 ugnot per 1000 gas |
| Storage deposit | 100 ugnot per byte |

**Package names are immutable.** A wrong name wastes the deposit. A new version suffix (e.g. `v2`) pays the deposit again. Double-check the four paths in preflight before the first broadcast.

## Package paths (v1)

```
gno.land/p/<NS>/townmath
gno.land/r/<NS>/villagersv1
gno.land/r/<NS>/jointv1
gno.land/r/<NS>/jointexamplev1
```

With your address as NS:

```
gno.land/p/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/townmath
gno.land/r/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/villagersv1
gno.land/r/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/jointv1
gno.land/r/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/jointexamplev1
```

## Build the deploy tree

From the repo root:

```bash
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
cd /path/to/Game
sh scripts/setns.sh g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3 v1
```

That writes `build/<ns>-v1-deploy/` (contract code only, no tests). Deploy scripts refuse to run if tests are still present.

## Environment for every script

```bash
export KEYNAME=<your-gnokey-name>          # the key that signs
export NS=g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3
export VER=v1
export CHAINID=onyx-1
export REMOTE=https://rpc.onyx.testnets.gno.land:443
export MODE=simulate                       # then broadcast
# optional: export KEYHOME=/path/to/your/keybase
# optional: export SIGNER_ADDR=g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3
```

`MODE=simulate` → `gnokey … -simulate only` (no broadcast).  
`MODE=broadcast` → `gnokey … -simulate skip` (signs and broadcasts).  
gnokey will **prompt for your password on the terminal**. Never put the password on the command line or in a file.

**Agents must not run these against Onyx.** Only you do.

## Testnet shortcut: one key for deploy and gas sponsoring (owner decision, testnet only)

If the mnemonic of your deploy key is in `server/secrets/funder.mnemonic` (the same key then also funds the account server's drips) and `server/.env` has `DEPLOY_KEYBASE_PASSWORD=<8+ characters>`, you can skip the interactive `gnokey add` and run every step through the wrapper. It imports the key into a git-ignored local keybase (`.keybase-testnet/`) and feeds the keybase password to `gnokey` without ever printing the mnemonic or the password:

```
sh scripts/deploy/testnet-key.sh import      # once; prints only the public address
export NS=$(sh scripts/deploy/testnet-key.sh address) VER=v1 CHAINID=onyx-1 REMOTE=https://rpc.onyx.testnets.gno.land:443
sh scripts/setns.sh $NS $VER
MODE=simulate  sh scripts/deploy/testnet-key.sh run scripts/deploy/00-preflight.sh
MODE=simulate  sh scripts/deploy/testnet-key.sh run scripts/deploy/01-deploy-townmath.sh
MODE=broadcast sh scripts/deploy/testnet-key.sh run scripts/deploy/01-deploy-townmath.sh
```

The namespace is the key's own address, so every package path uses it. Risk: the account-server host holds the key that is also the realms' admin; this is acceptable only on a testnet.

## Gas wanted and max-deposit

| Step | `-gas-wanted` | Notes |
| --- | --- | --- |
| townmath | 60 000 000 | measured ~36.4M |
| villagers | 60 000 000 | measured ~30.9M |
| town | **250 000 000** | measured ~163.9M; do not use less than 200M |
| townexample | 40 000 000 | measured ~12.9M locally; 40M is ample |
| SetTown / calls | 40 000 000 | SetTown alone is a few million |
| Settle (smoke) | **27 000 000** | full-crew 24 h settle ~25.8M |

`-max-deposit` defaults to `1000000000ugnot` (enough for the town package).

Rough deposit lock (100 ugnot/byte, local measure 2026-11-26): townmath ~4.99 + villagers ~3.98 + town ~21.85 ≈ **30.8 GNOT**, plus townexample (measure on simulate). Budget ~35 GNOT so you keep headroom.

## Deploy order (one script at a time)

Always run **simulate** for every step first (`MODE=simulate`), read the gas/storage, then re-run with `MODE=broadcast`.

```bash
export MODE=simulate
sh scripts/deploy/00-preflight.sh
sh scripts/deploy/01-deploy-townmath.sh
# review output, then:
export MODE=broadcast
sh scripts/deploy/01-deploy-townmath.sh
# WAIT for confirmation. Re-query sequence before the next package:
gnokey query auth/accounts/$SIGNER_ADDR -remote "$REMOTE"
# or: sh scripts/deploy/wait-confirm.sh <sequence-before-tx>

export MODE=simulate
sh scripts/deploy/02-deploy-villagers.sh
export MODE=broadcast
sh scripts/deploy/02-deploy-villagers.sh
# wait + re-query sequence again

export MODE=simulate
sh scripts/deploy/03-deploy-town.sh
export MODE=broadcast
sh scripts/deploy/03-deploy-town.sh
# wait + re-query

export MODE=simulate
sh scripts/deploy/04-deploy-townexample.sh
export MODE=broadcast
sh scripts/deploy/04-deploy-townexample.sh
# wait + re-query

export MODE=simulate
sh scripts/deploy/05-set-town.sh
export MODE=broadcast
sh scripts/deploy/05-set-town.sh
# wait

sh scripts/deploy/06-postcheck.sh   # queries only
```

### Why wait between broadcasts?

On a local gnodev, a second large `addpkg` from the **same** account failed CheckTx with **"signature verification failed"** while one key per package at sequence 0 worked. That is a local observation, not an Onyx measurement. On Onyx: **wait until each broadcast confirms**, then re-query `auth/accounts/<addr>` so the next tx uses the new sequence. Do not fire the next `addpkg` while the previous is still pending.

### If a broadcast fails

1. Copy the **exact** error text (CheckTx / DeliverTx / panic). Do not guess.
2. Re-query balance and `auth/accounts/<addr>` (sequence and account_number).
3. If the error is `signature verification failed` or sequence mismatch: wait, re-query sequence, retry **once** with the updated sequence (gnokey usually picks it up). If it fails again with the same text, stop and report the exact error — do not keep retrying.
4. If `out of gas`: raise `-gas-wanted` (override e.g. `GAS_TOWN=300000000`) and re-simulate first.
5. If `package already exists`: that path is taken; you must choose a new version suffix and re-run `setns.sh` (pays deposit again).
6. If `Admin()` in postcheck is not your address: stop. The deployer key was wrong (`noKeyAdmin` fallback fails silently for admin checks).

### Postcheck must show

- `town.Admin()` and `villagers.Admin()` = your address  
- `villagers.GetTown()` = exact `gno.land/r/<NS>/jointv1` (must start with `gno.land/r/`)  
- `Render("")` returns markdown; `Render("api/town")` returns JSON  
- Params / prices readable via qeval

## Smoke test (separate throwaway key)

Create a **smoke** key (not your main wallet). Fund it with about **3 GNOT** (faucet or a send from you).

```bash
gnokey add -nobackup smoke   # save the mnemonic in your secret store; do not paste into chat/git
# fund smoke address with ~3 GNOT
```

Then:

```bash
export KEYNAME=smoke
export SIGNER_ADDR=<smoke-bech32>
export NS=g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3
export CHAINID=onyx-1
export REMOTE=https://rpc.onyx.testnets.gno.land:443
export RESULTS_FILE=/tmp/joint-smoke.tsv
: > "$RESULTS_FILE"

export MODE=broadcast
sh scripts/smoke/01-create-tavern.sh
sh scripts/smoke/02-set-price.sh
sh scripts/smoke/03-hire.sh
sh scripts/smoke/04-settle.sh          # gas-wanted 27M
sh scripts/smoke/05-buy-good.sh
sh scripts/smoke/06-failing-call.sh    # expect: town: price must be 200 to 1200
sh scripts/smoke/07-msgrun-refuse.sh   # expect: town: CreateTavern must be a direct user call
sh scripts/smoke/08-render-api.sh
sh scripts/smoke/09-buyitem-simulate.sh  # simulate only — no spend
sh scripts/smoke/print-table.sh
```

Paste the table and any refusal text into your notes / `docs/spikes/findings.md` when you have them from Onyx.

### MsgRun note

`07-msgrun-refuse.sh` builds a tiny `main(cur realm)` that crosses into `CreateTavern` and passes a **`.gno` file** to `gnokey maketx run` (a directory panics in v1.8.0 with `expected user package path for "MPUserProd" but got ""`). The realm must refuse with exactly:

`town: CreateTavern must be a direct user call`

If Onyx blocks MsgRun earlier (e.g. `run_submitters` allowlist), the script prints that exact ante error instead — record it; the realm guard was not reached.

### Local-only simulate quirk (not Onyx)

On local gnodev, after one successful broadcast from an account, a later `-simulate only` for another large `addpkg` from the **same** account may fail CheckTx with `signature verification failed` while `-simulate skip` broadcast of the same package still succeeds. The Onyx runbook still says: wait for each broadcast to confirm and re-query sequence before the next. If Onyx itself returns that exact error, stop and report it — do not guess.

## Adena (browser wallet)

**Not required for play in this design.** The web app creates a browser key (Shamir 2-of-3) and signs in the browser. Adena remains optional for people who prefer an extension wallet. Do not block deploy on Adena gas settings; still worth a later check that any Adena path can set gas-wanted ≥ 27M for settles.

## Account-server funder key (separate)

The drip/account server needs its **own** low-balance funder key — not your main wallet. Follow **`server/README.md`** (Owner runbook): create a dedicated funder, fund it for drips, put the mnemonic only in the host secret store (`ACCOUNT_FUNDER_KEY_FILE`), set `ACCOUNT_MASTER_KEY` and `ACCOUNT_ALLOWED_ORIGIN`. Agents never create or fund that key for you on Onyx.

## Post-deploy config (web app + server)

Set these to the **exact** deployed paths (example with your NS and v1):

```bash
# Web / client
VITE_TOWN_PATH=gno.land/r/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/jointv1
VITE_VILLAGERS_PATH=gno.land/r/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/villagersv1
VITE_TOWNMATH_PATH=gno.land/p/g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3/townmath
VITE_CHAIN_ID=onyx-1
VITE_RPC_URL=https://rpc.onyx.testnets.gno.land:443

# Account server
ACCOUNT_RPC_URL=https://rpc.onyx.testnets.gno.land:443
ACCOUNT_CHAIN_ID=onyx-1
# plus funder + master key from server/README.md
```

JSON reads use gnoweb-style Render routes; see `docs/api/render-json.md` (`api/town`, `api/tavern/<addr>`, …).

## Total GNOT locked (order of magnitude)

| Package | ~deposit (GNOT) |
| --- | --- |
| townmath | ~5.0 |
| villagersv1 | ~4.0 |
| jointv1 | ~21.9 |
| jointexamplev1 | ~0.32 (local measure) |
| **full deploy** | **~31.1** |

Gameplay txs after that cost little gas in GNOT; storage for new joints/villagers is paid by the signer of those txs (smoke key / players).

## Local rehearsal (optional, agents / you)

Same scripts with `CHAINID=dev` and a local `REMOTE` against `gnodev local -no-web -no-watch -chain-id dev` and throwaway keys. Never point rehearsal at Onyx. See `docs/spikes/findings.md` for the empty-workspace + one-key-per-large-addpkg local quirk.
