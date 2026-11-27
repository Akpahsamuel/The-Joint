# Owner last three days — time-boxed checklist

**Hard close:** 2026-12-18 01:00 UTC.  
**Submit by:** evening of **2026-12-17 UTC** (≥ **6 hours** before close).

Assume ~3 calendar days. Adjust if you finish early. Agents do **not** sign Onyx or submit for you.

---

## Day −2 (e.g. Dec 15 UTC) — Deploy and host

| Window | Task | Est. |
| --- | --- | --- |
| Morning | Toolchain check: `gno version` = v1.8.0; `PATH` + `GNOROOT` set | 15m |
| Morning | `sh scripts/setns.sh <NS> v1` → review `build/<ns>-v1-deploy/` | 15m |
| Mid | Deploy with `docs/deploy/RUNBOOK.md`: each step `MODE=simulate` then `broadcast`; wait sequence between packages | 2–3h |
| Mid | `06-postcheck.sh`; confirm `Admin()` = deployer | 20m |
| Afternoon | Fund **funder** key (not main wallet); set account-server secrets in host store; deploy server + web HTTPS | 2–3h |
| Afternoon | Smoke: create joint, settle (≥27M gas), `api/town` Render | 45m |
| Evening | Buffer / sleep on any RPC or gas surprise | — |

**Exit criteria:** live town + villagers (+ townexample) on Onyx; web can read chain; drip works for one throwaway signup.

---

## Day −1 (e.g. Dec 16 UTC) — Demo data + friends

| Window | Task | Est. |
| --- | --- | --- |
| Morning | Create throwaway keys: `demo-pub-a/b`, `demo-farm-c/d`; fund each | 45m |
| Morning | `MODE=simulate` then `broadcast`: `scripts/demo/run-sequence.sh` with `DEMO_RUN=1` | 1–1.5h |
| Mid | Confirm sped-up clock (**10 s/game hour**) and say so in notes | 10m |
| Mid | Buy neon or pack on camera path; save **tx hash** for explorer shot | 20m |
| Afternoon | Capture live screenshots 05–11 (`docs/demo/SCREENSHOTS.md`) | 1h |
| Afternoon | Soft test with **2–3 real people** (friends): signup, open joint, settle; note bugs only if blocking | 2h |
| Evening | Freeze feature work; README placeholders still empty until URLs final | — |

**Exit criteria:** town looks alive; shop tx exists; no critical play-blocker; demo accounts disclosed in your notes.

---

## Day 0 (e.g. Dec 17 UTC) — Record, publish, submit

| Window | Task | Est. |
| --- | --- | --- |
| Morning | Pre-recording checklist (`docs/demo/SCRIPT.md`) | 30m |
| Morning | Record 2–3 min take (2 takes max); upload video | 2–3h |
| Mid | Publish **public** repo; confirm no private planning files are tracked (`git ls-files`) | 30m |
| Mid | Fill README Try-it links + `docs/demo/SUBMISSION.md` links | 30m |
| Afternoon | Paste submission form; attach video; short + long description | 45m |
| Afternoon | **Submit** on DoraHacks | 15m |
| **≥ 18:00 UTC Dec 17** | Safety margin starts — do not plan first-time deploy here | **6h+ before 01:00 UTC Dec 18** |
| Evening | Recheck links once; leave funder topped up for judges | 20m |

**Exit criteria:** form accepted; public repo; live links; video plays; honesty lines present.

---

## Quick command crib

```bash
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
# deploy: see docs/deploy/RUNBOOK.md
# demo-data:
export NS=... VER=v1 CHAINID=onyx-1 REMOTE=https://rpc.onyx.testnets.gno.land:443
export ADMIN_KEY=... PUB_A_KEY=... PUB_B_KEY=... FARM_C_KEY=... FARM_D_KEY=...
export MODE=simulate DEMO_RUN=1
sh scripts/demo/run-sequence.sh
export MODE=broadcast
sh scripts/demo/run-sequence.sh   # password prompt only — never on CLI
```

## Do not

- Put mnemonics/passwords in chat, git, or script args  
- Fake organic traffic or hide sped-up clock  
- Promise income or cash-out  
- Use a “Gno…” product name  
- Wait until Dec 18 morning to submit
