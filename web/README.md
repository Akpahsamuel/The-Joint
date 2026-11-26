# Tavern Town web app

Browser game for Tavern Town. Players pick an `@handle` (email + password) or continue with Google.
The account server holds the game key encrypted and releases it after login; the browser signs in-page.
Testnet only: **Your account is held by Tavern Town's server. Gold has no cash value. Income is not promised.**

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
| `buffer` | MIT | browser Buffer polyfill |
| `vite` 6.4.6 / `vitest` / `typescript` / `jsdom` / `fake-indexeddb` | MIT | build and tests |

Shamir / recovery-phrase libraries are **not** used. `npm audit --omit=dev` should be clean for production deps.

## Account server

Call sites are marked `// PROVISIONAL(19c)`. Default uses an in-memory mock (`VITE_USE_MOCK_ACCOUNT` unset or not `0`). Point at the real server with `VITE_USE_MOCK_ACCOUNT=0` and `VITE_ACCOUNT_URL`. Sessions use `credentials: 'include'`. Google sign-in is a full-page redirect (no Google JavaScript).

## Device key vault

After login the 32-byte key stays in memory and is also stored in IndexedDB encrypted with a **non-extractable** WebCrypto AES-GCM key. Logout wipes memory and the vault. If the vault is missing, the app asks the account session for `keyBlob` again (`GET /session/key`, provisional).

## Not in this package

Realm code, account server, owner keys, public deploys. EA/Sims assets are forbidden.
