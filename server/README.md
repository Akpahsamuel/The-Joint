# Tavern Town account + drip server (19c)

Browser players pick an `@handle` and play without a wallet extension. The web app creates a key and splits it 2 of 3; this server stores **one** share, authenticates the player to release it, and sends a starter GNOT drip so the browser key can pay gas and storage deposits.

This server never sees the device share, the recovery share, or the rebuilt key.

## API (JSON)

CORS is locked to `ACCOUNT_ALLOWED_ORIGIN`. HTTPS is terminated by the host; the process listens on plain HTTP inside the container.

| method | path | body / notes | response |
| --- | --- | --- | --- |
| GET | `/healthz` | | `{ "status": "ok" }` |
| GET | `/pow` | hashcash-style SHA-256 leading zero bits; 5 min TTL; single use | `{ "challenge", "difficulty" }` |
| GET | `/handle/:name` | | `{ "available": bool }` |
| POST | `/signup` | `{ handle, password, address, serverShare (base64), pow:{challenge,nonce} }` | `{ "ok": true }` or `{ "error" }` |
| POST | `/login` | `{ handle, password }` | `{ "address", "serverShare" }` or generic error |
| GET | `/drip-status/:address` | reads chain balance | `{ "funded", "balanceUgnot" }` |

Handle rules: 3–24 chars `[a-z0-9_]`, lower-cased, unique. Address: bech32 `g1...`. One account per address. PoW replaces a captcha (no third-party script).

**Contract note vs the provisional web-app plan (section 4):** captcha became PoW (`GET /pow` + `pow` on signup); `POST /drip-status` became `GET /drip-status/:address`; `/healthz` was added.

## Config / env

| name | required | default | meaning |
| --- | --- | --- | --- |
| `ACCOUNT_LISTEN` | | `:8080` | bind address |
| `ACCOUNT_ALLOWED_ORIGIN` | yes | | CORS allowlist (exact origin) |
| `ACCOUNT_MASTER_KEY` | yes | | 32-byte AES-GCM key, base64 or hex |
| `ACCOUNT_DB_PATH` | | `/data/account.db` | SQLite file |
| `ACCOUNT_RPC_URL` | | Onyx RPC | chain RPC |
| `ACCOUNT_CHAIN_ID` | | `onyx-1` | chain id |
| `ACCOUNT_FUNDER_MNEMONIC` | one of | | dedicated low-balance funder mnemonic |
| `ACCOUNT_FUNDER_KEY_FILE` | one of | | path to a file containing that mnemonic |
| `ACCOUNT_DRIP_UGNOT` | | `1000000` | starter drip (1 GNOT) |
| `ACCOUNT_DRIP_FLOOR_UGNOT` | | `5000000` | pause drips below this funder balance |
| `ACCOUNT_DRIP_DAILY_CAP_UGNOT` | | `100000000` | global daily ugnot cap |
| `ACCOUNT_SIGNUPS_PER_IP_PER_DAY` | | `3` | anti-sybil |
| `ACCOUNT_POW_DIFFICULTY` | | `16` | leading zero bits |
| `ACCOUNT_POW_TTL_SECONDS` | | `300` | challenge lifetime |

Never put the master key or funder mnemonic in the image, the repo, logs, or tests.

## Owner runbook (manual; never run by an agent)

1. Create a **dedicated** funder key (not the main wallet). Example local-only:
   ```bash
   export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
   gnokey add -nobackup funder   # write the mnemonic to a secret store; do not paste it into chat or git
   ```
2. Fund that address on Onyx from your faucet/wallet with enough GNOT for drips (each signup defaults to 1 GNOT; a pub needs ~0.41 GNOT deposit plus gas). Keep a reserve above `ACCOUNT_DRIP_FLOOR_UGNOT`.
3. Generate a master key: `openssl rand -base64 32`.
4. Put the mnemonic in a host secret file (mode 600). Set `ACCOUNT_FUNDER_KEY_FILE` (compose mounts it read-only).
5. Set `ACCOUNT_ALLOWED_ORIGIN` to the real web origin (e.g. `https://play.example`).
6. Terminate TLS at the reverse proxy; proxy to the container’s `:8080`.
7. Do **not** deploy or fund from this agent. You sign and fund.

### Key rotation

- **Master key:** decrypt all `server_share_enc` with the old key, re-encrypt with the new key in a maintenance window, then swap `ACCOUNT_MASTER_KEY`. Keep a backup of the old key until every row is rewritten.
- **Funder key:** create a new dedicated key, fund it, update the secret file / env, restart. Leave a small balance on the old key until in-flight drips settle, then drain and retire it.

## Develop / test

```bash
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
cd server
go test ./...
```

`TestDripOnLocalGnodev` starts `gnodev local` on `127.0.0.1:26761` with a throwaway funder and asserts a real balance read.

## Docker

```bash
cd server
docker build -t taverntown-accountserver:local .
# compose needs ACCOUNT_MASTER_KEY and a funder mnemonic file on the host
```
