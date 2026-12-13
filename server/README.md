# The Joint account + drip server

Browser players pick an `@handle` and play without a wallet extension. The web app creates a 32-byte game key in the browser and sends it to this server over TLS at signup. The server stores the key **AES-GCM encrypted** with `ACCOUNT_MASTER_KEY`, releases it after login (email/password or Google), and sends a starter GNOT drip so the browser key can pay gas and storage deposits.

## Custody (read this)

This server **holds each player's game key**. Anyone with the master key and the database can decrypt every key and move that player's testnet funds. That is intentional for friction-free hackathon login. Use **testnet only**. Do not reuse this design or these keys for mainnet or anything valuable. Prefer a dedicated low-balance funder wallet; never put your main wallet mnemonic here.

Shamir 2-of-3 and recovery phrases are **not** used.

## API (JSON)

CORS is locked to `ACCOUNT_ALLOWED_ORIGIN` (credentials allowed). HTTPS is terminated by the host; the process listens on plain HTTP inside the container.

| method | path | request | response |
| --- | --- | --- | --- |
| GET | `/healthz` | | `{ "status": "ok" }` |
| GET | `/pow` | | `{ "challenge", "difficulty" }` |
| GET | `/handle/:name` | | `{ "available": bool }` |
| POST | `/signup` | `{ handle, email?, password, address, keyBlob (b64 32 bytes), pow }` | `{ "ok": true, "session" }` |
| POST | `/login` | `{ handle? \| email?, password }` | `{ handle, address, keyBlob, session }` or generic error |
| GET | `/me` | session cookie or `Authorization: Bearer` (HMAC-signed opaque id) | `{ handle, address, email, google }` |
| POST | `/logout` | session | `{ "ok": true }` |
| GET | `/drip-status/:address` | | `{ "funded", "balanceUgnot" }` |
| POST | `/password/reset-request` | `{ email }` | always `{ "ok": true }` with **202** |
| POST | `/password/reset` | `{ token, newPassword }` | `{ "ok": true }` |
| GET | `/auth/google/start` | | 302 → Google (PKCE + state) |
| GET | `/auth/google/callback` | Google redirect | 302 → app `/auth/callback?code=…` (one-time) |
| POST | `/auth/exchange` | `{ code }` | first-time `{ needsSignup: true, session }` or returning `{ needsSignup: false, handle, address, keyBlob, session }` |
| POST | `/signup/google` | `{ session, handle, address, keyBlob, pow }` | `{ ok, handle, address, session }` |

Handle: 3–24 chars `[a-z0-9_]`, lower-cased, unique. Password min length **10**, argon2id. Email optional on password signup (required to enable reset). One account per address, per Google `sub`, per email. Sessions last 30 days (httpOnly Secure SameSite=Lax cookie + JSON `session`).

## Config / env

| name | required | default | meaning |
| --- | --- | --- | --- |
| `ACCOUNT_LISTEN` | | `:8080` | bind address |
| `ACCOUNT_ALLOWED_ORIGIN` | yes | | CORS allowlist (exact origin) |
| `ACCOUNT_APP_ORIGIN` | | same as allowed | browser app origin for redirects |
| `ACCOUNT_MASTER_KEY` | yes | | 32-byte AES-GCM key, base64 or hex |
| `SESSION_SECRET` | yes | | ≥32-byte secret (base64, hex, or raw) |
| `ACCOUNT_DB_PATH` | | `/data/account.db` | SQLite file |
| `ACCOUNT_RPC_URL` | | Onyx RPC | chain RPC |
| `ACCOUNT_CHAIN_ID` | | `onyx-1` | chain id |
| `ACCOUNT_FUNDER_MNEMONIC` / `ACCOUNT_FUNDER_KEY_FILE` | one of | | dedicated funder mnemonic |
| `ACCOUNT_DRIP_UGNOT` | | `1000000` | starter drip (1 GNOT) |
| `ACCOUNT_DRIP_FLOOR_UGNOT` | | `5000000` | pause drips below this |
| `ACCOUNT_DRIP_DAILY_CAP_UGNOT` | | `100000000` | global daily ugnot cap |
| `ACCOUNT_SIGNUPS_PER_IP_PER_DAY` | | `3` | anti-sybil |
| `ACCOUNT_TOPUP_BELOW_UGNOT` | | `100000` | testnet top-up: a signed-in account below this gets `ACCOUNT_DRIP_UGNOT` again (0 turns top-ups off) |
| `ACCOUNT_TOPUPS_PER_DAY` | | `3` | top-ups per account per day; they count toward the daily cap |
| `ACCOUNT_POW_DIFFICULTY` | | `16` | leading zero bits |
| `ACCOUNT_POW_TTL_SECONDS` | | `300` | challenge lifetime |
| `GOOGLE_CLIENT_ID` | if Google | | Web application OAuth client id |
| `GOOGLE_CLIENT_SECRET` | if Google | | required when client id is set |
| `GOOGLE_REDIRECT_URL` | if Google | | must match Google console (e.g. `https://api.example/auth/google/callback`) |
| `GOOGLE_AUTH_URL` / `GOOGLE_TOKEN_URL` / `GOOGLE_JWKS_URL` / `GOOGLE_ISSUER` | | Google defaults | override only for tests |
| `SMTP_HOST` | for reset mail | | empty disables email |
| `SMTP_PORT` | | `587` | |
| `SMTP_USER` / `SMTP_PASSWORD` | | | SMTP auth |
| `SMTP_FROM` | with host | | From address |

Never put master key, session secret, Google secret, SMTP password, or funder mnemonic in the image, the repo, logs, or tests.

## Owner runbook (manual; never run by an agent)

1. **Funder key** (not your main wallet):
   ```bash
   export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
   gnokey add -nobackup funder   # save mnemonic in a secret store only
   ```
   Fund it on Onyx (~1 GNOT per signup + gas). Keep a reserve above `ACCOUNT_DRIP_FLOOR_UGNOT`.

2. **Master key + session secret:**
   ```bash
   openssl rand -base64 32   # ACCOUNT_MASTER_KEY
   openssl rand -base64 32   # SESSION_SECRET
   ```

3. **Google OAuth (optional but recommended):**
   - Google Cloud Console → create a project → OAuth consent screen (Testing mode + test users is fine for the hackathon).
   - Create credentials → OAuth client ID → type **Web application**.
   - Authorised redirect URI = your public `GOOGLE_REDIRECT_URL` (must hit this server’s `/auth/google/callback`).
   - Put client id/secret in the host secret store. If `GOOGLE_CLIENT_ID` is set without secret/redirect, the process **refuses to start**.

4. **SMTP (optional, for password reset):** set `SMTP_HOST`, `SMTP_FROM`, and auth. If unset, the server starts and logs that reset emails are disabled.

5. Set `ACCOUNT_ALLOWED_ORIGIN` / `ACCOUNT_APP_ORIGIN` to the real web origin. Terminate TLS at the reverse proxy; proxy to `:8080`.

6. Do **not** deploy or fund from an agent. You sign and fund.

### Key rotation

- **Master key:** decrypt all `key_blob_enc` with the old key, re-encrypt with the new key, then swap `ACCOUNT_MASTER_KEY`.
- **Funder key:** new dedicated key, fund it, update the secret file, restart.

## Develop / test

```bash
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
cd server
go test ./...
```

Google flows are tested against a **local fake OIDC** (JWKS + signed ID tokens). Real Google and real SMTP are not exercised in CI.

## Docker

```bash
cd server
docker build -t thejoint-accountserver:local .
```
