# Hosting The Joint (web app + account server)

One small Linux server with Docker is enough. Caddy gets HTTPS certificates automatically.

1. Point two DNS names at the server, for example `play.example.com` (the game) and `api.example.com` (the account server).
2. On the server, clone the repo and fill:
   - `deploy/.env` from `deploy/.env.example`: `APP_DOMAIN`, `API_DOMAIN`, `NS` (the address the realms were deployed under).
   - `server/.env`: `ACCOUNT_MASTER_KEY`, `SESSION_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and SMTP values if used. Compose loads that file into the account server (`env_file`), then sets the origins, the database path, and `GOOGLE_REDIRECT_URL=https://<API_DOMAIN>/auth/google/callback`. That redirect replaces any localhost value in `server/.env`. Do not also put empty `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in the compose `environment` block: an empty value would override the file and turn Google off.
   - `server/secrets/funder.mnemonic`: the funder key (a mnemonic or a 64-hex private key), funded with testnet GNOT.
3. In Google Cloud, open the OAuth client (type Web application) and add both of these. Scheme, host, and path must match exactly:
   - Authorised redirect URI: `https://<API_DOMAIN>/auth/google/callback`
   - Authorised JavaScript origin: `https://<APP_DOMAIN>`
4. Start: `cd deploy && docker compose up -d --build`. Check `https://API_DOMAIN/healthz` and open `https://APP_DOMAIN`.

Notes: the web app's public config (RPC, account server URL, realm paths) is baked in at build time, so rebuild the `web` service after changing `deploy/.env`. Never put a secret in a `VITE_` value. Back up `ACCOUNT_MASTER_KEY`: without it the stored accounts cannot be read.

## Mainnet (gnoland-1)

A second stack in `deploy/mainnet/`, separate from the testnet one: own database, own secrets, own funder wallet. GNOT on mainnet is real money, and the account server holds every player's game key (see "Custody" in `server/README.md`). Keep the funder balance small.

1. DNS: two new names, for example `play-mainnet.example.com` and `api-mainnet.example.com`. If this is the same server as the testnet stack, stop that stack's Caddy first (both want ports 80 and 443) or serve the four names from one Caddy.
2. `deploy/mainnet/.env` from `deploy/mainnet/.env.example`: `APP_DOMAIN`, `API_DOMAIN`, `NS`.
3. `server/.env.mainnet`: start from `server/.env`, but use a NEW `ACCOUNT_MASTER_KEY` and `SESSION_SECRET` (`openssl rand -hex 32`), never the testnet ones. Chain, RPC and drip limits (0.2 GNOT per drip, 10 GNOT a day) are set in the compose file; `server/mainnet.env.example` lists them.
4. `server/secrets/mainnet-funder.key`: a NEW wallet, never the owner key, funded with a few GNOT. The drip floor is 2 GNOT: below it sends pause.
5. Google sign-in (optional): add `https://<API_DOMAIN>/auth/google/callback` and the origin `https://<APP_DOMAIN>` to the OAuth client.
6. `cd deploy/mainnet && docker compose up -d --build`. Check `https://<API_DOMAIN>/healthz`, then open the app and run one real action with a fresh account.

A season is not started on mainnet. Without one there is no pot and no prizes; `StartSeason` is an admin call by the owner.
