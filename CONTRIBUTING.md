# Contributing

Thanks for looking at The Joint. This is a small hackathon codebase; keep changes focused and testable.

Code identifiers keep historical "tavern" naming (CreateTavern, GetTavern, the Tavern struct, api/tavern/... routes, JSON keys like pubs). Player-facing copy says "joint". Deployed realm paths are jointv1 / jointexamplev1 (see scripts/setns.sh).

## Ground rules

- **No secrets.** Never commit mnemonics, private keys, `ACCOUNT_MASTER_KEY`, funder keys, SMTP/Google secrets, or key files. Do not paste them into issues or chat.
- **No EA / Sims assets, names, or catchphrases.** Original art and copy only.
- **No “Gno” product-name prefix** and no claim of official Gno.land affiliation.
- **No cash-out, income promises, or referral rewards.** Gold is non-cashable.
- Prefer small PRs. Say what you ran. Do not claim a fix works without a command output.
- Do not change deploy scripts to auto-broadcast; the owner signs Onyx txs.

## Where tests live

| Area | Path | How to run |
| --- | --- | --- |
| Realm formulas / town / villagers / example | `realm/tests/<name>/` | `export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"` then `gno test ./realm/tests/<name> -v` |
| Account server | `server/tests/` | `cd server && go test ./tests -count=1` |
| Web unit | `web/tests/` (and colocated `*.test.ts` under `web/src` as present) | `cd web && npm test` |
| Web e2e | `web/tests/e2e/` | `bash web/tests/e2e/run.sh` (local gnodev + accountserver; throwaway keys) |

Realm **production** code stays under `realm/p/` and `realm/r/` with **no** `*_test.gno` beside it. New realm tests go in `realm/tests/`.

## Toolchain

Gno **v1.8.0**. Always:

```bash
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
```

Node **20+** for `web/`. Go version as in `server/go.mod`.

## Before you open a PR

1. Run the suites that touch your change.
2. Keep the README honesty rules intact.
3. Update `docs/GAMEPLAY.md` / `docs/DESIGN.md` if you change player-visible numbers.
4. Do not add dependencies without a license that allows the use; note it in the README credits table.

## License

Contributions are accepted under the MIT license (`LICENSE`).
