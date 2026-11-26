# Tavern Town web app

Browser game for Tavern Town. Players pick an `@handle` and play with no wallet extension.
Testnet only: **gold has no cash value; income is not promised.**

## Scripts

```bash
cd web
npm install
npm run test
npm run build
npm run dev
```

Node 20+ (see `.nvmrc`).

## Dependencies (pinned) and licenses

| package | license (as published) | use |
| --- | --- | --- |
| `@gnolang/gno-js-client` | Apache-2.0 | chain wallet / RPC |
| `@gnolang/tm2-js-client` | Apache-2.0 | tx endpoints |
| `shamir-secret-sharing` | MIT | 2-of-3 key split |
| `@scure/bip39` | MIT | recovery word list |
| `buffer` | MIT | browser Buffer polyfill |
| `vite` 6.4.6 / `vitest` / `typescript` / `jsdom` | MIT | build and tests |

`npm audit --omit=dev` is clean. Remaining `npm audit` hits are **dev-only** (vitest → tinypool); not shipped in the production bundle.

## Account server

Call sites are marked `// PROVISIONAL(19c)`. Default uses an in-memory mock (`VITE_USE_MOCK_ACCOUNT` unset or not `0`). Point at the real server with `VITE_USE_MOCK_ACCOUNT=0` and `VITE_ACCOUNT_URL`.

## Not in this package

Realm code, owner keys, public deploys. EA/Sims assets are forbidden.
