#!/bin/bash
# Full local rehearsal of deploy + smoke on gnodev (throwaway keys only).
# NEVER points at Onyx or any public RPC. NEVER prints mnemonics.
# Usage: bash scripts/rehearse-local.sh   (bash for tee process substitution)
set -eu

export PATH="${HOME}/.gno/bin:${PATH:-}"
export GNOROOT="${GNOROOT:-${HOME}/.gno/src/gno}"

ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
# Paths must not contain spaces (gnokey -home=... is one argv; keep scratch simple).
# Session artifacts still live under the agent store via a symlink when possible.
STORE="${CURSOR_AGENT_STORE:-${HOME}/Library/Application Support/Cursor/AgentStores/cursor_agent_stores/28a3e75b-35e4-4f64-8c8d-9518b7de5123/files}"
SCRATCH="${TMPDIR:-/tmp}/tavern-deploy-rehearsal"
mkdir -p "$STORE" 2>/dev/null || true
ln -sfn "$SCRATCH" "$STORE/deploy-rehearsal" 2>/dev/null || true
KB="${SCRATCH}/kb"
WS="${SCRATCH}/ws"
LOG="${SCRATCH}/rehearsal.log"
GNODEV_LOG="${SCRATCH}/gnodev.log"
RESULTS_FILE="${SCRATCH}/smoke-results.tsv"
PASS="rehearsal-throwaway-only"
RPC="127.0.0.1:26771"
CHAINID=dev

mkdir -p "$SCRATCH"
rm -rf "$KB" "$WS"
mkdir -p "$KB" "$WS"
: >"$WS/gnowork.toml"
: >"$LOG"
: >"$RESULTS_FILE"

exec > >(tee -a "$LOG") 2>&1

echo "=== Tavern Town local rehearsal $(date -u +%Y-%m-%dT%H:%M:%SZ) ==="
echo "ROOT=$ROOT SCRATCH=$SCRATCH RPC=$RPC"
gno version 2>/dev/null || true
gnokey version || true

create_key() {
	name=$1
	tmp=$(mktemp)
	gnokey add -home "$KB" -insecure-password-stdin -nobackup "$name" >"$tmp" 2>&1 <<EOF
$PASS
$PASS
EOF
	if grep -qi mnemonic "$tmp"; then
		echo "ERROR: key creation printed a mnemonic for $name" >&2
		rm -f "$tmp"
		exit 1
	fi
	addr=$(sed -n 's/.*addr: \([^ ]*\).*/\1/p' "$tmp" | head -n 1)
	rm -f "$tmp"
	: "${addr:?no address for $name}"
	printf '%s\n' "$addr"
}

echo "--- throwaway keys (addresses only; -nobackup) ---"
ADDR_OWNER=$(create_key owner)
ADDR_TM=$(create_key deploy-tm)
ADDR_VIL=$(create_key deploy-vil)
ADDR_TOWN=$(create_key deploy-town)
ADDR_EX=$(create_key deploy-ex)
ADDR_SMOKE=$(create_key smoke)
echo "owner (single-key attempt) $ADDR_OWNER"
echo "deploy-tm   $ADDR_TM"
echo "deploy-vil  $ADDR_VIL"
echo "deploy-town $ADDR_TOWN"
echo "deploy-ex   $ADDR_EX"
echo "smoke       $ADDR_SMOKE"

# NS = owner address so paths match the Onyx convention (namespace = deployer).
NS=$(printf '%s' "$ADDR_OWNER" | tr '[:upper:]' '[:lower:]')
echo "NS=$NS"
sh "$ROOT/scripts/setns.sh" "$NS" v1

GNPID=""
stop_gnodev() {
	if [ -n "${GNPID:-}" ] && kill -0 "$GNPID" 2>/dev/null; then
		kill "$GNPID" 2>/dev/null || true
		sleep 1
		kill -9 "$GNPID" 2>/dev/null || true
		wait "$GNPID" 2>/dev/null || true
	fi
	GNPID=""
}

cleanup() {
	stop_gnodev
	if [ -f "$GNODEV_LOG" ]; then
		sed -i.bak 's/mnemonic="[^"]*"/mnemonic="[redacted]"/g' "$GNODEV_LOG" 2>/dev/null || true
		rm -f "${GNODEV_LOG}.bak"
	fi
	echo "--- cleanup done ---"
}
trap cleanup EXIT

start_gnodev() {
	stop_gnodev
	rm -rf "$WS"
	mkdir -p "$WS"
	: >"$WS/gnowork.toml"
	: >"$GNODEV_LOG"
	echo "--- starting gnodev ---"
	gnodev local \
		-C "$WS" \
		-root "$GNOROOT" \
		-no-web \
		-no-watch \
		-chain-id "$CHAINID" \
		-node-rpc-listener "$RPC" \
		-add-account "${ADDR_OWNER}=10000000000000ugnot" \
		-add-account "${ADDR_TM}=10000000000000ugnot" \
		-add-account "${ADDR_VIL}=10000000000000ugnot" \
		-add-account "${ADDR_TOWN}=10000000000000ugnot" \
		-add-account "${ADDR_EX}=10000000000000ugnot" \
		-add-account "${ADDR_SMOKE}=5000000000ugnot" \
		>"$GNODEV_LOG" 2>&1 &
	GNPID=$!
	echo "gnodev pid $GNPID"
	i=0
	while [ "$i" -lt 90 ]; do
		if curl -sf "http://${RPC}/status" >/dev/null; then
			echo "gnodev ready after ${i}s"
			return 0
		fi
		if ! kill -0 "$GNPID" 2>/dev/null; then
			echo "gnodev exited early; log tail:"
			tail -80 "$GNODEV_LOG" || true
			return 1
		fi
		i=$((i + 1))
		sleep 1
	done
	echo "gnodev RPC timeout; log tail:"
	tail -80 "$GNODEV_LOG" || true
	return 1
}

pipe_run() {
	printf '%s\n' "$PASS" | sh "$1"
}

export KEYHOME="$KB"
export CHAINID
export REMOTE="$RPC"
export NS
export VER=v1
export GNOKEY_INSECURE_STDIN=1
export RESULTS_FILE
export DEPLOY_TREE="$ROOT/build/${NS}-v1-deploy"

run_deploy_step() {
	# run_deploy_step <keyname> <addr> <script>
	# Returns the broadcast exit code (0 = OK).
	export KEYNAME=$1
	export SIGNER_ADDR=$2
	script=$3
	export MODE=simulate
	echo ""
	echo "---- SIMULATE $script as $KEYNAME ----"
	# Local quirk: -simulate only after a prior broadcast from the same account
	# may fail CheckTx ("signature verification failed") while -simulate skip
	# broadcast still works. Record simulate failures; do not abort on them.
	pipe_run "$script" || echo "(simulate exited non-zero; continuing — see findings quirk)"
	export MODE=broadcast
	echo ""
	echo "---- BROADCAST $script as $KEYNAME ----"
	_brc=0
	pipe_run "$script" || _brc=$?
	sleep 2
	gnokey query "auth/accounts/$SIGNER_ADDR" -remote "$REMOTE" || true
	return "$_brc"
}

start_gnodev || exit 1

export KEYNAME=owner
export SIGNER_ADDR="$ADDR_OWNER"
export MODE=simulate
echo ""
echo "######## PREFLIGHT ########"
pipe_run "$ROOT/scripts/deploy/00-preflight.sh"

echo ""
echo "######## ATTEMPT A: single key (owner-like, wait between) ########"
SINGLE_OK=1
set +e
run_deploy_step owner "$ADDR_OWNER" "$ROOT/scripts/deploy/01-deploy-townmath.sh"
rc1=$?
set -e
if [ "$rc1" -ne 0 ]; then
	SINGLE_OK=0
	echo "townmath failed under single key (rc=$rc1)"
fi

if [ "$SINGLE_OK" = 1 ]; then
	for step in \
		"$ROOT/scripts/deploy/02-deploy-villagers.sh" \
		"$ROOT/scripts/deploy/03-deploy-town.sh" \
		"$ROOT/scripts/deploy/04-deploy-townexample.sh"; do
		set +e
		run_deploy_step owner "$ADDR_OWNER" "$step"
		rc=$?
		set -e
		if [ "$rc" -ne 0 ]; then
			echo "SINGLE-KEY FAIL on $step rc=$rc — exact error is in the log above."
			SINGLE_OK=0
			break
		fi
		sleep 3
	done
fi

if [ "$SINGLE_OK" = 1 ]; then
	export KEYNAME=owner
	export SIGNER_ADDR="$ADDR_OWNER"
	export MODE=simulate
	pipe_run "$ROOT/scripts/deploy/05-set-town.sh" || true
	export MODE=broadcast
	pipe_run "$ROOT/scripts/deploy/05-set-town.sh"
	pipe_run "$ROOT/scripts/deploy/06-postcheck.sh"
	DEPLOY_MODE=single
else
	echo ""
	echo "######## ATTEMPT B: one key per package (local gnodev workaround) ########"
	echo "Restarting empty gnodev so package paths are free..."
	start_gnodev || exit 1

	run_deploy_step deploy-tm "$ADDR_TM" "$ROOT/scripts/deploy/01-deploy-townmath.sh"
	run_deploy_step deploy-vil "$ADDR_VIL" "$ROOT/scripts/deploy/02-deploy-villagers.sh"
	run_deploy_step deploy-town "$ADDR_TOWN" "$ROOT/scripts/deploy/03-deploy-town.sh"
	set +e
	run_deploy_step deploy-ex "$ADDR_EX" "$ROOT/scripts/deploy/04-deploy-townexample.sh"
	ex_rc=$?
	set -e
	if [ "$ex_rc" -ne 0 ]; then
		echo "WARNING: townexample deploy failed (rc=$ex_rc). Continuing smoke; record exact error in findings."
		TOWNEXAMPLE_OK=0
	else
		TOWNEXAMPLE_OK=1
	fi

	# SetTown must be signed by villagers admin (= deploy-vil).
	export KEYNAME=deploy-vil
	export SIGNER_ADDR="$ADDR_VIL"
	export MODE=simulate
	pipe_run "$ROOT/scripts/deploy/05-set-town.sh" || true
	export MODE=broadcast
	pipe_run "$ROOT/scripts/deploy/05-set-town.sh"

	export KEYNAME=deploy-town
	export SIGNER_ADDR="$ADDR_TOWN"
	echo "NOTE: town.Admin=$ADDR_TOWN villagers.Admin=$ADDR_VIL (split keys)."
	pipe_run "$ROOT/scripts/deploy/06-postcheck.sh"
	DEPLOY_MODE=split
fi
: "${TOWNEXAMPLE_OK:=1}"

echo ""
echo "######## SMOKE (throwaway smoke key, 5 GNOT premine) ########"
export KEYNAME=smoke
export SIGNER_ADDR="$ADDR_SMOKE"
export MODE=broadcast

pipe_run "$ROOT/scripts/smoke/01-create-tavern.sh"
pipe_run "$ROOT/scripts/smoke/02-set-price.sh"
pipe_run "$ROOT/scripts/smoke/03-hire.sh"
pipe_run "$ROOT/scripts/smoke/04-settle.sh"
pipe_run "$ROOT/scripts/smoke/05-buy-good.sh"
pipe_run "$ROOT/scripts/smoke/06-failing-call.sh"
pipe_run "$ROOT/scripts/smoke/07-msgrun-refuse.sh"
sh "$ROOT/scripts/smoke/08-render-api.sh"
pipe_run "$ROOT/scripts/smoke/09-buyitem-simulate.sh"
sh "$ROOT/scripts/smoke/print-table.sh"

echo ""
echo "=== REHEARSAL COMPLETE deploy_mode=$DEPLOY_MODE ==="
echo "log=$LOG"
echo "results=$RESULTS_FILE"
