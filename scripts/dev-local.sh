#!/bin/bash
# One command, fully LOCAL, no Onyx: a seeded local chain + the account server + the web app with hot reload.
# Throwaway keys only; nothing here touches your real key, server/.env or Onyx. Ctrl-C stops everything.
#
#   bash scripts/dev-local.sh            # then open http://localhost:5174
#
# What you get: the real realms deployed on a local gnodev chain (game clock sped up to 10 s per hour), four demo
# players already playing (2 joints, 2 farms, a villager, some trades), the real account server (username +
# password signup works and drips 10 GNOT), and the web app via `vite dev`.
# Google sign-in is on when server/.env has GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. The script never
# prints those values. It always points the redirect and the app origin at this stack's localhost ports
# (not 127.0.0.1, and not whatever port is saved in server/.env).
# Env overrides: APP_PORT (5174), ACCT_PORT (18080), RPC_PORT (26881).
set -eu

export PATH="/opt/homebrew/bin:${HOME}/.gno/bin:${PATH:-}"
export GNOROOT="${GNOROOT:-${HOME}/.gno/src/gno}"

ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
WEB="$ROOT/web"
SCRATCH="${TMPDIR:-/tmp}/joint-dev-local"
APP_PORT="${APP_PORT:-5174}"
ACCT_PORT="${ACCT_PORT:-18080}"
RPC_PORT="${RPC_PORT:-26881}"
RPC="127.0.0.1:${RPC_PORT}"

rm -rf "$SCRATCH"
mkdir -p "$SCRATCH/bin" "$SCRATCH/data"

PIDS=""
cleanup() {
	set +e
	echo ""
	echo "--- stopping local stack ---"
	for p in $PIDS; do kill "$p" 2>/dev/null; done
	if [ -f "$SCRATCH/dev.env" ]; then
		gp=$(sed -n 's/^GNODEV_PID=//p' "$SCRATCH/dev.env" | head -n 1)
		[ -n "$gp" ] && kill "$gp" 2>/dev/null
	fi
	sleep 1
	for p in $PIDS; do kill -9 "$p" 2>/dev/null; done
	echo "stopped."
}
trap cleanup EXIT INT TERM

[ -d "$WEB/node_modules" ] || (cd "$WEB" && npm install --no-audit --no-fund)

echo "--- funder key for the local account server (throwaway) ---"
( cd "$WEB" && node tests/e2e/gen-funder.mjs "$SCRATCH/funder.mnemonic" "$SCRATCH/funder.addr" ) >/dev/null
FUNDER_ADDR=$(tr -d '\n' <"$SCRATCH/funder.addr")

echo "--- local chain + realms + demo town (about a minute) ---"
SCRATCH="$SCRATCH/chain" RPC="$RPC" FUNDER_ADDR="$FUNDER_ADDR" KEEP_RUNNING=1 \
	bash "$ROOT/scripts/demo/rehearse-local.sh" >"$SCRATCH/chain.log" 2>&1 || {
	echo "chain setup failed; last lines:"; tail -30 "$SCRATCH/chain.log"; exit 1; }
mv "$SCRATCH/chain/dev.env" "$SCRATCH/dev.env" 2>/dev/null || cp "$SCRATCH/chain/dev.env" "$SCRATCH/dev.env"
# shellcheck disable=SC1091
. "$SCRATCH/dev.env"
echo "chain ready: NS=$NS town=$TOWN_PKG"

echo "--- account server ---"
( cd "$ROOT/server" && go build -o "$SCRATCH/bin/accountserver" ./cmd/accountserver ) 2>&1 | grep -v -E "warning|mdbx|note:" || true
ORIGIN="http://localhost:${APP_PORT}"
# Public URLs stay on localhost (same host as the web app). 127.0.0.1 is a different site for cookies and OAuth.
GOOGLE_REDIRECT_URL="http://localhost:${ACCT_PORT}/auth/google/callback"
# Read one key from an env file. The value stays in the caller; this function does not echo it.
dotenv_get() {
	key=$1
	file=$2
	[ -f "$file" ] || return 0
	awk -v key="$key" '
		/^[[:space:]]*#/ { next }
		/^[[:space:]]*$/ { next }
		{
			line = $0
			sub(/^export[[:space:]]+/, "", line)
			eq = index(line, "=")
			if (eq == 0) next
			k = substr(line, 1, eq - 1)
			gsub(/^[[:space:]]+|[[:space:]]+$/, "", k)
			if (k != key) next
			v = substr(line, eq + 1)
			gsub(/^[[:space:]]+|[[:space:]]+$/, "", v)
			gsub(/\r/, "", v)
			if ((v ~ /^".*"$/) || (v ~ /^'\''.*'\''$/)) v = substr(v, 2, length(v) - 2)
			print v
			exit
		}
	' "$file"
}
ENV_FILE="$ROOT/server/.env"
gid=$(dotenv_get GOOGLE_CLIENT_ID "$ENV_FILE")
gsec=$(dotenv_get GOOGLE_CLIENT_SECRET "$ENV_FILE")
GOOGLE_NOTE="Google:      off (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in server/.env to enable)"
if [ -n "$gid" ] && [ -z "$gsec" ]; then
	GOOGLE_NOTE="Google:      off (GOOGLE_CLIENT_ID is set but GOOGLE_CLIENT_SECRET is empty)"
	gid=""
elif [ -n "$gid" ] && [ -n "$gsec" ]; then
	GOOGLE_NOTE="Google:      on — register this redirect URI: ${GOOGLE_REDIRECT_URL}"
fi
(
	# Drop anything inherited from the parent shell, then set Google only for this process.
	unset GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_REDIRECT_URL
	unset GOOGLE_AUTH_URL GOOGLE_TOKEN_URL GOOGLE_JWKS_URL GOOGLE_ISSUER
	if [ -n "$gid" ] && [ -n "$gsec" ]; then
		# Set the URL again here: the unset above clears the parent copy.
		export GOOGLE_CLIENT_ID="$gid" GOOGLE_CLIENT_SECRET="$gsec"
		export GOOGLE_REDIRECT_URL="http://localhost:${ACCT_PORT}/auth/google/callback"
	fi
	export ACCOUNT_LISTEN="127.0.0.1:${ACCT_PORT}"
	export ACCOUNT_ALLOWED_ORIGIN="$ORIGIN" ACCOUNT_APP_ORIGIN="$ORIGIN"
	export ACCOUNT_MASTER_KEY="$(openssl rand -base64 32)" SESSION_SECRET="$(openssl rand -base64 32)"
	export ACCOUNT_DB_PATH="$SCRATCH/data/account.db"
	export ACCOUNT_RPC_URL="http://${RPC}" ACCOUNT_CHAIN_ID="$CHAINID"
	export ACCOUNT_FUNDER_KEY_FILE="$SCRATCH/funder.mnemonic"
	export ACCOUNT_DRIP_UGNOT=10000000 ACCOUNT_DRIP_FLOOR_UGNOT=1000000
	export ACCOUNT_POW_DIFFICULTY=8 ACCOUNT_SIGNUPS_PER_IP_PER_DAY=50
	exec "$SCRATCH/bin/accountserver"
) >"$SCRATCH/accountserver.log" 2>&1 &
PIDS="$PIDS $!"
for i in $(seq 1 30); do
	curl -sf "http://127.0.0.1:${ACCT_PORT}/healthz" >/dev/null && break
	[ "$i" -eq 30 ] && { echo "account server failed"; tail -20 "$SCRATCH/accountserver.log"; exit 1; }
	sleep 0.5
done

echo "--- web app (vite dev) ---"
cd "$WEB"
VITE_USE_MOCK_ACCOUNT=0 \
VITE_ACCOUNT_URL="http://localhost:${ACCT_PORT}" \
VITE_RPC_URL="http://${RPC}" \
VITE_CHAIN_ID="$CHAINID" \
VITE_TOWN_PKG="$TOWN_PKG" \
VITE_VILLAGERS_PKG="gno.land/r/${NS}/villagersv1" \
	npx vite --host localhost --port "$APP_PORT" --strictPort >"$SCRATCH/vite.log" 2>&1 &
PIDS="$PIDS $!"
for i in $(seq 1 60); do
	curl -sf "http://localhost:${APP_PORT}/" >/dev/null && break
	[ "$i" -eq 60 ] && { echo "vite failed"; tail -20 "$SCRATCH/vite.log"; exit 1; }
	sleep 0.5
done

cat <<MSG

==================================================================
  The Joint, local stack is up (no Onyx, throwaway keys)
  Open:        http://localhost:${APP_PORT}     (use "localhost", not 127.0.0.1)
  ${GOOGLE_NOTE}
  Sign up:     any username + a password of 10+ characters (you get 10 test GNOT)
  Demo town:   Amber Arms, Copper Cup (joints); River Plots, Hill Hops (farms)
  Game clock:  10 seconds per game hour
  Chain:       http://${RPC}   realm: ${TOWN_PKG}
  Logs:        ${SCRATCH}/*.log
  Edit files in web/src and the page reloads. Ctrl-C stops everything.
==================================================================
MSG
wait
