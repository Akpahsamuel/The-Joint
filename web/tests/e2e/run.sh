#!/bin/bash
# Real local e2e: gnodev + accountserver + vite preview + Playwright.
# Throwaway keys only. Never prints mnemonics. Never touches Onyx.
set -eu

export PATH="${HOME}/.gno/bin:${PATH:-}"
export GNOROOT="${GNOROOT:-${HOME}/.gno/src/gno}"

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../../.." && pwd)
WEB="$ROOT/web"
SCRATCH="${TMPDIR:-/tmp}/tavern-web-e2e-$$"
KB="$SCRATCH/kb"
WS="$SCRATCH/ws"
PASS="e2e-throwaway-only"
RPC="${E2E_RPC:-127.0.0.1:26881}"
ACCT_PORT="${E2E_ACCT_PORT:-18080}"
APP_PORT="${E2E_APP_PORT:-4173}"
CHAINID=dev
HANDLE="e2e_$(date +%s | tail -c 6)"
PASSWORD="password1234"

mkdir -p "$KB" "$WS" "$SCRATCH/bin" "$SCRATCH/data"
: >"$WS/gnowork.toml"
echo "=== web e2e scratch=$SCRATCH rpc=$RPC handle=$HANDLE ==="

cleanup() {
	set +e
	[ -n "${PREVIEW_PID:-}" ] && kill "$PREVIEW_PID" 2>/dev/null
	[ -n "${ACCT_PID:-}" ] && kill "$ACCT_PID" 2>/dev/null
	[ -n "${GNPID:-}" ] && kill "$GNPID" 2>/dev/null
	sleep 1
	[ -n "${PREVIEW_PID:-}" ] && kill -9 "$PREVIEW_PID" 2>/dev/null
	[ -n "${ACCT_PID:-}" ] && kill -9 "$ACCT_PID" 2>/dev/null
	[ -n "${GNPID:-}" ] && kill -9 "$GNPID" 2>/dev/null
	if [ -f "$SCRATCH/gnodev.log" ]; then
		sed -i.bak 's/mnemonic="[^"]*"/mnemonic="[redacted]"/g' "$SCRATCH/gnodev.log" 2>/dev/null || true
	fi
	echo "--- cleanup ---"
}
trap cleanup EXIT

create_key() {
	name=$1
	tmp=$(mktemp)
	gnokey add -home "$KB" -insecure-password-stdin -nobackup "$name" >"$tmp" 2>&1 <<EOF
$PASS
$PASS
EOF
	if grep -qi mnemonic "$tmp"; then
		echo "ERROR: mnemonic leaked for $name" >&2
		rm -f "$tmp"
		exit 1
	fi
	addr=$(sed -n 's/.*addr: \([^ ]*\).*/\1/p' "$tmp" | head -n 1)
	rm -f "$tmp"
	: "${addr:?no address for $name}"
	printf '%s\n' "$addr"
}

echo "--- throwaway deploy keys ---"
ADDR_TM=$(create_key deploy-tm)
ADDR_VIL=$(create_key deploy-vil)
ADDR_TOWN=$(create_key deploy-town)
# Namespace = deploy-town address (lowercase), matching Onyx convention.
NS=$(printf '%s' "$ADDR_TOWN" | tr '[:upper:]' '[:lower:]')
echo "NS=$NS"

echo "--- funder (node; mnemonic file mode 600) ---"
node "$WEB/tests/e2e/gen-funder.mjs" "$SCRATCH/funder.mnemonic" "$SCRATCH/funder.addr"
ADDR_FUNDER=$(tr -d '\n' <"$SCRATCH/funder.addr")
echo "funder $ADDR_FUNDER"

echo "--- gnodev ---"
gnodev local \
	-C "$WS" \
	-root "$GNOROOT" \
	-no-web \
	-no-watch \
	-empty-blocks \
	-chain-id "$CHAINID" \
	-node-rpc-listener "$RPC" \
	-add-account "${ADDR_TM}=10000000000000ugnot" \
	-add-account "${ADDR_VIL}=10000000000000ugnot" \
	-add-account "${ADDR_TOWN}=10000000000000ugnot" \
	-add-account "${ADDR_FUNDER}=10000000000ugnot" \
	>"$SCRATCH/gnodev.log" 2>&1 &
GNPID=$!
for i in $(seq 1 90); do
	if curl -sf "http://${RPC}/status" >/dev/null; then
		echo "gnodev ready after ${i}s"
		break
	fi
	if ! kill -0 "$GNPID" 2>/dev/null; then
		tail -40 "$SCRATCH/gnodev.log" || true
		exit 1
	fi
	sleep 1
	if [ "$i" -eq 90 ]; then
		echo "gnodev timeout"
		tail -40 "$SCRATCH/gnodev.log" || true
		exit 1
	fi
done

echo "--- setns + deploy ---"
sh "$ROOT/scripts/setns.sh" "$NS" v1
export KEYHOME="$KB"
export CHAINID
export REMOTE="$RPC"
export NS
export VER=v1
export GNOKEY_INSECURE_STDIN=1
export MODE=broadcast
export DEPLOY_TREE="$ROOT/build/${NS}-v1-deploy"

pipe() {
	printf '%s\n' "$PASS" | sh "$1"
}

export KEYNAME=deploy-tm
pipe "$ROOT/scripts/deploy/01-deploy-townmath.sh"
export KEYNAME=deploy-vil
pipe "$ROOT/scripts/deploy/02-deploy-villagers.sh"
export KEYNAME=deploy-town
pipe "$ROOT/scripts/deploy/03-deploy-town.sh"
# SetTown must be signed by villagers deployer
export KEYNAME=deploy-vil
pipe "$ROOT/scripts/deploy/05-set-town.sh"

TOWN_PKG="gno.land/r/${NS}/jointv1"
echo "TOWN_PKG=$TOWN_PKG"

echo "--- build accountserver ---"
( cd "$ROOT/server" && go build -o "$SCRATCH/bin/accountserver" ./cmd/accountserver )

MASTER=$(openssl rand -base64 32)
SESSION=$(openssl rand -base64 32)
ORIGIN="http://127.0.0.1:${APP_PORT}"

echo "--- start accountserver ---"
ACCOUNT_LISTEN="127.0.0.1:${ACCT_PORT}" \
ACCOUNT_ALLOWED_ORIGIN="$ORIGIN" \
ACCOUNT_APP_ORIGIN="$ORIGIN" \
ACCOUNT_MASTER_KEY="$MASTER" \
SESSION_SECRET="$SESSION" \
ACCOUNT_DB_PATH="$SCRATCH/data/account.db" \
ACCOUNT_RPC_URL="http://${RPC}" \
ACCOUNT_CHAIN_ID="$CHAINID" \
ACCOUNT_FUNDER_KEY_FILE="$SCRATCH/funder.mnemonic" \
ACCOUNT_DRIP_UGNOT=10000000 \
ACCOUNT_DRIP_FLOOR_UGNOT=1000000 \
ACCOUNT_POW_DIFFICULTY=8 \
ACCOUNT_SIGNUPS_PER_IP_PER_DAY=20 \
	"$SCRATCH/bin/accountserver" >"$SCRATCH/accountserver.log" 2>&1 &
ACCT_PID=$!
for i in $(seq 1 30); do
	if curl -sf "http://127.0.0.1:${ACCT_PORT}/healthz" >/dev/null; then
		echo "accountserver ready"
		break
	fi
	sleep 0.5
	if [ "$i" -eq 30 ]; then
		echo "accountserver failed"
		tail -40 "$SCRATCH/accountserver.log" || true
		exit 1
	fi
done

echo "--- build web ---"
cd "$WEB"
VITE_USE_MOCK_ACCOUNT=0 \
VITE_ACCOUNT_URL="http://127.0.0.1:${ACCT_PORT}" \
VITE_RPC_URL="http://${RPC}" \
VITE_CHAIN_ID="$CHAINID" \
VITE_TOWN_PKG="$TOWN_PKG" \
VITE_VILLAGERS_PKG="gno.land/r/${NS}/villagersv1" \
	npm run build

echo "--- vite preview ---"
VITE_RPC_URL="http://${RPC}" VITE_ACCOUNT_URL="http://127.0.0.1:${ACCT_PORT}" npx vite preview --host 127.0.0.1 --port "$APP_PORT" --strictPort >"$SCRATCH/preview.log" 2>&1 &
PREVIEW_PID=$!
for i in $(seq 1 40); do
	if curl -sf "http://127.0.0.1:${APP_PORT}/" >/dev/null; then
		echo "preview ready"
		break
	fi
	sleep 0.5
	if [ "$i" -eq 40 ]; then
		tail -40 "$SCRATCH/preview.log" || true
		exit 1
	fi
done

echo "--- playwright drive ---"
APP_URL="http://127.0.0.1:${APP_PORT}" \
RPC_URL="http://${RPC}" \
TOWN_PKG="$TOWN_PKG" \
HANDLE="$HANDLE" \
PASSWORD="$PASSWORD" \
	node "$WEB/tests/e2e/drive.mjs"

echo "=== e2e finished ==="
