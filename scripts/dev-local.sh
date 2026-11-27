#!/bin/bash
# One command, fully LOCAL, no Onyx: a seeded local chain + the account server + the web app with hot reload.
# Throwaway keys only; nothing here touches your real key, server/.env or Onyx. Ctrl-C stops everything.
#
#   bash scripts/dev-local.sh            # then open http://localhost:5174
#
# What you get: the real realms deployed on a local gnodev chain (game clock sped up to 10 s per hour), four demo
# players already playing (2 joints, 2 farms, a villager, some trades), the real account server (username +
# password signup works and drips 10 GNOT), and the web app via `vite dev`. Google login is off locally.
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
ACCOUNT_LISTEN="127.0.0.1:${ACCT_PORT}" \
ACCOUNT_ALLOWED_ORIGIN="$ORIGIN" ACCOUNT_APP_ORIGIN="$ORIGIN" \
ACCOUNT_MASTER_KEY="$(openssl rand -base64 32)" SESSION_SECRET="$(openssl rand -base64 32)" \
ACCOUNT_DB_PATH="$SCRATCH/data/account.db" \
ACCOUNT_RPC_URL="http://${RPC}" ACCOUNT_CHAIN_ID="$CHAINID" \
ACCOUNT_FUNDER_KEY_FILE="$SCRATCH/funder.mnemonic" \
ACCOUNT_DRIP_UGNOT=10000000 ACCOUNT_DRIP_FLOOR_UGNOT=1000000 \
ACCOUNT_POW_DIFFICULTY=8 ACCOUNT_SIGNUPS_PER_IP_PER_DAY=50 \
	"$SCRATCH/bin/accountserver" >"$SCRATCH/accountserver.log" 2>&1 &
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
  Sign up:     any username + a password of 10+ characters (you get 10 test GNOT)
  Demo town:   Amber Arms, Copper Cup (joints); River Plots, Hill Hops (farms)
  Game clock:  10 seconds per game hour
  Chain:       http://${RPC}   realm: ${TOWN_PKG}
  Logs:        ${SCRATCH}/*.log
  Edit files in web/src and the page reloads. Ctrl-C stops everything.
==================================================================
MSG
wait
