#!/bin/bash
# Local rehearsal of demo-data on gnodev (throwaway keys only).
# NEVER points at Onyx. NEVER prints mnemonics. Kills gnodev on exit.
# Usage: bash scripts/demo/rehearse-local.sh
set -eu

export PATH="${HOME}/.gno/bin:${PATH:-}"
export GNOROOT="${GNOROOT:-${HOME}/.gno/src/gno}"

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
SCRATCH="${SCRATCH:-${TMPDIR:-/tmp}/tavern-demo-rehearsal}"
KB="${SCRATCH}/kb"
WS="${SCRATCH}/ws"
LOG="${SCRATCH}/demo-rehearsal.log"
GNODEV_LOG="${SCRATCH}/gnodev.log"
RESULTS_FILE="${SCRATCH}/demo-results.tsv"
PASS="demo-rehearsal-throwaway-only"
RPC="${RPC:-127.0.0.1:26781}"
CHAINID=dev

mkdir -p "$SCRATCH"
rm -rf "$KB" "$WS"
mkdir -p "$KB" "$WS"
: >"$WS/gnowork.toml"
: >"$LOG"
: >"$RESULTS_FILE"

exec > >(tee -a "$LOG") 2>&1

echo "=== The Joint demo-data local rehearsal $(date -u +%Y-%m-%dT%H:%M:%SZ) ==="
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
ADDR_ADMIN=$(create_key admin)
ADDR_PUBA=$(create_key demo-pub-a)
ADDR_PUBB=$(create_key demo-pub-b)
ADDR_FARMC=$(create_key demo-farm-c)
ADDR_FARMD=$(create_key demo-farm-d)
echo "admin     $ADDR_ADMIN"
echo "demo-pub-a  $ADDR_PUBA   # disclose as demo account"
echo "demo-pub-b  $ADDR_PUBB   # disclose as demo account"
echo "demo-farm-c $ADDR_FARMC  # disclose as demo account"
echo "demo-farm-d $ADDR_FARMD  # disclose as demo account"

NS=$(printf '%s' "$ADDR_ADMIN" | tr '[:upper:]' '[:lower:]')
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
	if [ "${KEEP_RUNNING:-0}" != "1" ]; then
		stop_gnodev
	fi
	if [ -f "$GNODEV_LOG" ]; then
		sed -i.bak 's/mnemonic="[^"]*"/mnemonic="[redacted]"/g' "$GNODEV_LOG" 2>/dev/null || true
		rm -f "${GNODEV_LOG}.bak"
	fi
	if [ "${KEEP_RUNNING:-0}" = "1" ]; then
		echo "--- cleanup: gnodev left running (KEEP_RUNNING=1) ---"
	else
		echo "--- cleanup: gnodev stopped ---"
	fi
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
		-empty-blocks \
		-chain-id "$CHAINID" \
		-node-rpc-listener "$RPC" \
		-add-account "${FUNDER_ADDR:-$ADDR_ADMIN}=10000000000ugnot" \
		-add-account "${ADDR_ADMIN}=10000000000000ugnot" \
		-add-account "${ADDR_PUBA}=5000000000ugnot" \
		-add-account "${ADDR_PUBB}=5000000000ugnot" \
		-add-account "${ADDR_FARMC}=5000000000ugnot" \
		-add-account "${ADDR_FARMD}=5000000000ugnot" \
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
	# Some demo scripts make several gnokey calls; feed many password lines.
	{
		i=0
		while [ "$i" -lt 30 ]; do
			printf '%s\n' "$PASS"
			i=$((i + 1))
		done
	} | sh "$1"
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
	export KEYNAME=$1
	export SIGNER_ADDR=$2
	script=$3
	export MODE=simulate
	echo ""
	echo "---- SIMULATE $script as $KEYNAME ----"
	pipe_run "$script" || echo "(simulate exited non-zero; continuing)"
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

echo ""
echo "######## DEPLOY (single admin key) ########"
SINGLE_OK=1
set +e
run_deploy_step admin "$ADDR_ADMIN" "$ROOT/scripts/deploy/01-deploy-townmath.sh"
rc1=$?
set -e
if [ "$rc1" -ne 0 ]; then
	SINGLE_OK=0
	echo "townmath failed (rc=$rc1)"
fi

if [ "$SINGLE_OK" = 1 ]; then
	for step in \
		"$ROOT/scripts/deploy/02-deploy-villagers.sh" \
		"$ROOT/scripts/deploy/03-deploy-town.sh" \
		"$ROOT/scripts/deploy/04-deploy-townexample.sh"; do
		set +e
		run_deploy_step admin "$ADDR_ADMIN" "$step"
		rc=$?
		set -e
		if [ "$rc" -ne 0 ]; then
			echo "DEPLOY FAIL on $step rc=$rc"
			SINGLE_OK=0
			break
		fi
		sleep 2
	done
fi

if [ "$SINGLE_OK" != 1 ]; then
	echo "FATAL: deploy failed; cannot rehearse demo-data" >&2
	exit 1
fi

export KEYNAME=admin
export SIGNER_ADDR="$ADDR_ADMIN"
export MODE=broadcast
pipe_run "$ROOT/scripts/deploy/05-set-town.sh"
pipe_run "$ROOT/scripts/deploy/06-postcheck.sh"

echo ""
echo "######## DEMO-DATA SEQUENCE (broadcast; one password per call via pipe_run) ########"
export MODE=broadcast
export DEMO_VID_FILE="${SCRATCH}/vid.txt"
DEMO="$ROOT/scripts/demo"

DEMO_FAILS=0
demo_as() {
	# demo_as <keyname> <addr> <script>
	export KEYNAME=$1
	export SIGNER_ADDR=$2
	script=$3
	echo ""
	echo "######## DEMO as $KEYNAME ($SIGNER_ADDR) :: $script ########"
	_rc=0
	pipe_run "$script" || _rc=$?
	sleep 1
	if [ "$_rc" -ne 0 ]; then
		echo "DEMO_STEP_FAIL rc=$_rc script=$script"
		DEMO_FAILS=$((DEMO_FAILS + 1))
	fi
	return 0
}

demo_as admin "$ADDR_ADMIN" "$DEMO/00-set-clock.sh"
demo_as admin "$ADDR_ADMIN" "$DEMO/01-start-season.sh"

export DEMO_PUB_NAME="Amber Arms"
demo_as demo-pub-a "$ADDR_PUBA" "$DEMO/10-create-pub.sh"
export DEMO_PRICE_CG=450
demo_as demo-pub-a "$ADDR_PUBA" "$DEMO/10b-set-price.sh"
demo_as demo-pub-a "$ADDR_PUBA" "$DEMO/11-hire.sh"

export DEMO_PUB_NAME="Copper Cup"
demo_as demo-pub-b "$ADDR_PUBB" "$DEMO/10-create-pub.sh"
export DEMO_PRICE_CG=750
demo_as demo-pub-b "$ADDR_PUBB" "$DEMO/10b-set-price.sh"

export DEMO_FARM_NAME="River Plots"
demo_as demo-farm-c "$ADDR_FARMC" "$DEMO/12-create-farm.sh"

export DEMO_FARM_NAME="Hill Hops"
demo_as demo-farm-d "$ADDR_FARMD" "$DEMO/12-create-farm.sh"
export DEMO_CROP=1
demo_as demo-farm-d "$ADDR_FARMD" "$DEMO/12b-set-crop.sh"

export DEMO_TO="$ADDR_PUBA" DEMO_SEED=42
demo_as admin "$ADDR_ADMIN" "$DEMO/20-mint-villager.sh"
demo_as demo-pub-a "$ADDR_PUBA" "$DEMO/21-assign-crew.sh"
demo_as demo-pub-a "$ADDR_PUBA" "$DEMO/22-day-off.sh"

export DEMO_GOOD=1 DEMO_QTY=10
demo_as demo-pub-a "$ADDR_PUBA" "$DEMO/30-buy-good.sh"

demo_as demo-farm-c "$ADDR_FARMC" "$DEMO/50-settle.sh"
export DEMO_GOOD=1 DEMO_QTY=5
demo_as demo-farm-c "$ADDR_FARMC" "$DEMO/31-sell-good.sh"

export DEMO_ITEM=neon DEMO_SEND_UGNOT=2000000
demo_as demo-pub-a "$ADDR_PUBA" "$DEMO/40-buy-item.sh"

demo_as demo-pub-a "$ADDR_PUBA" "$DEMO/50-settle.sh"
demo_as demo-pub-b "$ADDR_PUBB" "$DEMO/50-settle.sh"
demo_as demo-farm-d "$ADDR_FARMD" "$DEMO/50-settle.sh"

sh "$DEMO/print-table.sh"
echo "DEMO_FAILS=$DEMO_FAILS"

echo ""
echo "======== Render api/town (after demo) ========"
gnokey query vm/qrender -home "$KB" -remote "$REMOTE" -data "gno.land/r/${NS}/jointv1:api/town" || true
echo ""
echo "======== Render api/top ========"
gnokey query vm/qrender -home "$KB" -remote "$REMOTE" -data "gno.land/r/${NS}/jointv1:api/top" || true

echo ""
echo "=== DEMO REHEARSAL COMPLETE ==="
echo "log=$LOG"
echo "results=$RESULTS_FILE"
echo "Disclosure: demo-pub-a/b and demo-farm-c/d are throwaway demo accounts."

if [ "${KEEP_RUNNING:-0}" = "1" ]; then
	# Used by scripts/dev-local.sh: leave the seeded local chain running and describe it.
	{
		echo "RPC=$RPC"
		echo "CHAINID=$CHAINID"
		echo "NS=$NS"
		echo "TOWN_PKG=gno.land/r/${NS}/jointv1"
		echo "GNODEV_PID=$GNPID"
	} >"$SCRATCH/dev.env"
fi
