# Owner checklist — before DoraHacks submission

Agents leave placeholders and owner-only steps here. Do not put keys or mnemonics in the repo.

## Placeholders to fill

| File | Line(s) | What |
| --- | --- | --- |
| `README.md` | 26 | Section comment `<!-- OWNER: fill after deploy -->` |
| `README.md` | 27 | Town gnoweb URL |
| `README.md` | 28 | Villagers gnoweb URL |
| `README.md` | 29 | townexample Render / gnoweb URL |
| `README.md` | 30 | Public web app URL |
| `README.md` | 31 | Demo video URL |

After filling, delete the HTML comments so judges see clean links.

## Manual steps (owner)

1. **Publish the repo** publicly (GitHub or equivalent). Before publishing, rebuild a clean git history (two early local commits still contain private planning files) and run `git ls-files | grep -iE "superpowers|AGENTS"` to confirm nothing private is tracked.
2. **Deploy to Onyx** using `docs/deploy/RUNBOOK.md` (you sign every tx). Confirm `Admin()` equals the deployer.
3. **Host the account server** (`server/README.md`): master key, session secret, funder (not your main wallet), drip caps, HTTPS, CORS origin, optional Google OAuth + SMTP.
4. **Host the web app** with `VITE_USE_MOCK_ACCOUNT=0`, `VITE_ACCOUNT_URL`, and the deployed town package path / RPC.
5. **Smoke on Onyx:** open a pub, settle (≥27M gas-wanted), buy a cheap shop item if funded, open Render + `api/town`.
6. **Fill README “Try it” links** (table above).
7. **Record a short demo video** (connect/login → open business → settle / brew or buy → show gnoweb Render). Upload and paste the URL into README line 31.
8. **Write the DoraHacks short description** (reuse the README one-liner + “testnet; gold has no cash value; income not promised”).
9. **Submit on DoraHacks** before the deadline (**2026-12-18 01:00 UTC**; aim for evening of Dec 17 UTC): public repo, live testnet, real Gno component, README, video, short description. Project name must **not** use a “Gno” prefix.
10. **Licence:** MIT is in `LICENSE`. Change only if you decide otherwise and update README Credits/License.

## Optional polish

- Replace local mock screenshots in `docs/img/` with live Onyx captures once hosted.
- Confirm `npm audit --omit=dev` clean in `web/` before linking the live app.
- Re-run `bash web/tests/e2e/run.sh` on your machine after any web/server change.

## Do not

- Commit mnemonics, `.env` with secrets, or operator/funder key files.
- Promise income or cash-out in the DoraHacks blurb.
- Ship EA/Sims assets or names.
