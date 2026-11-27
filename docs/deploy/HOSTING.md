# Hosting The Joint (web app + account server)

One small Linux server with Docker is enough. Caddy gets HTTPS certificates automatically.

1. Point two DNS names at the server, for example `play.example.com` (the game) and `api.example.com` (the account server).
2. On the server, clone the repo and fill:
   - `deploy/.env` from `deploy/.env.example`: `APP_DOMAIN`, `API_DOMAIN`, `NS` (the address the realms were deployed under).
   - `server/.env`: `ACCOUNT_MASTER_KEY`, `SESSION_SECRET`, Google and SMTP values if used. The compose file sets the origins, the redirect URL and the database path for you.
   - `server/secrets/funder.mnemonic`: the funder key (a mnemonic or a 64-hex private key), funded with testnet GNOT.
3. In Google Cloud, add the redirect URI `https://API_DOMAIN/auth/google/callback`.
4. Start: `cd deploy && docker compose up -d --build`. Check `https://API_DOMAIN/healthz` and open `https://APP_DOMAIN`.

Notes: the web app's public config (RPC, account server URL, realm paths) is baked in at build time, so rebuild the `web` service after changing `deploy/.env`. Never put a secret in a `VITE_` value. Back up `ACCOUNT_MASTER_KEY`: without it the stored accounts cannot be read.
