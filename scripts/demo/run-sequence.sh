#!/bin/sh
# Print (and optionally run) the demo-data sequence for a deployed town.
# Required env: NS CHAINID REMOTE MODE KEYHOME(optional) VER(default v1)
# Per-step keys (owner sets these to throwaway names):
#   ADMIN_KEY  PUB_A_KEY  PUB_B_KEY  FARM_C_KEY  FARM_D_KEY
# Set DEMO_RUN=1 to execute; default only prints the plan (safe).
# Never passes a password on the command line.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
DEMO="$ROOT/scripts/demo"

: "${NS:?set NS}"
: "${CHAINID:=onyx-1}"
: "${REMOTE:=https://rpc.onyx.testnets.gno.land:443}"
: "${MODE:=simulate}"
: "${VER:=v1}"

ADMIN_KEY="${ADMIN_KEY:-}"
PUB_A_KEY="${PUB_A_KEY:-}"
PUB_B_KEY="${PUB_B_KEY:-}"
FARM_C_KEY="${FARM_C_KEY:-}"
FARM_D_KEY="${FARM_D_KEY:-}"
DEMO_RUN="${DEMO_RUN:-0}"

export NS CHAINID REMOTE MODE VER
export RESULTS_FILE="${RESULTS_FILE:-$ROOT/build/demo-results.tsv}"
: >"$RESULTS_FILE"

echo "=== Tavern Town demo-data plan ==="
echo "NS=$NS CHAINID=$CHAINID REMOTE=$REMOTE MODE=$MODE DEMO_RUN=$DEMO_RUN"
echo "RESULTS_FILE=$RESULTS_FILE"
echo ""
echo "| # | key env | script | intent | gas-wanted |"
echo "| --- | --- | --- | --- | --- |"
echo "| 1 | ADMIN_KEY | 00-set-clock.sh | SecondsPerGameHour=10 (demo speed) | 40M |"
echo "| 2 | ADMIN_KEY | 01-start-season.sh | StartSeason 7d | 40M |"
echo "| 3 | PUB_A_KEY | 10-create-pub.sh | Amber Arms | 40M |"
echo "| 4 | PUB_A_KEY | 10b-set-price.sh | price 450 cg | 40M |"
echo "| 5 | PUB_A_KEY | 11-hire.sh | Hire staff | 40M |"
echo "| 6 | PUB_B_KEY | 10-create-pub.sh | Copper Cup | 40M |"
echo "| 7 | PUB_B_KEY | 10b-set-price.sh | price 750 cg | 40M |"
echo "| 8 | FARM_C_KEY | 12-create-farm.sh | River Plots (grain) | 40M |"
echo "| 9 | FARM_D_KEY | 12-create-farm.sh | Hill Hops | 40M |"
echo "| 10 | FARM_D_KEY | 12b-set-crop.sh | crop=1 hops | 40M |"
echo "| 11 | ADMIN_KEY | 20-mint-villager.sh | Mint to Pub A | 40M |"
echo "| 12 | PUB_A_KEY | 21-assign-crew.sh | Assign crew | 40M |"
echo "| 13 | PUB_A_KEY | 22-day-off.sh | Day off | 40M |"
echo "| 14 | PUB_A_KEY | 30-buy-good.sh | Buy 10 grain from Town Farm | 40M |"
echo "| 15 | FARM_C_KEY | 50-settle.sh | Farm catch-up harvest | 27M |"
echo "| 16 | FARM_C_KEY | 31-sell-good.sh | Sell 5 grain to Town Farm | 40M |"
echo "| 17 | PUB_A_KEY | 40-buy-item.sh | Neon 2 GNOT → pot | 40M + 2 GNOT |"
echo "| 18 | PUB_A_KEY | 50-settle.sh | Pub settle | 27M |"
echo "| 19 | PUB_B_KEY | 50-settle.sh | Pub settle | 27M |"
echo "| 20 | FARM_D_KEY | 50-settle.sh | Farm settle | 27M |"
echo ""
echo "Disclosure: all PUB_* / FARM_* keys are throwaway demo accounts, not organic players."
echo "Narrate: game clock is admin-set to 10 seconds per game hour for the demo."

if [ "$DEMO_RUN" != "1" ]; then
	echo ""
	echo "Plan only. To execute: export DEMO_RUN=1 and the five KEY envs, then re-run."
	echo "Always MODE=simulate once, then MODE=broadcast (owner signs; password prompt)."
	exit 0
fi

need() {
	eval "v=\${$1:-}"
	if [ -z "$v" ]; then
		echo "error: set $1" >&2
		exit 2
	fi
}
need ADMIN_KEY
need PUB_A_KEY
need PUB_B_KEY
need FARM_C_KEY
need FARM_D_KEY

run_as() {
	export KEYNAME=$1
	shift
	echo ""
	echo "######## as KEYNAME=$KEYNAME ########"
	sh "$@"
}

run_as "$ADMIN_KEY" "$DEMO/00-set-clock.sh"
run_as "$ADMIN_KEY" "$DEMO/01-start-season.sh"

export DEMO_PUB_NAME="Amber Arms"
run_as "$PUB_A_KEY" "$DEMO/10-create-pub.sh"
export DEMO_PRICE_CG=450
run_as "$PUB_A_KEY" "$DEMO/10b-set-price.sh"
run_as "$PUB_A_KEY" "$DEMO/11-hire.sh"

export DEMO_PUB_NAME="Copper Cup"
run_as "$PUB_B_KEY" "$DEMO/10-create-pub.sh"
export DEMO_PRICE_CG=750
run_as "$PUB_B_KEY" "$DEMO/10b-set-price.sh"

export DEMO_FARM_NAME="River Plots"
run_as "$FARM_C_KEY" "$DEMO/12-create-farm.sh"

export DEMO_FARM_NAME="Hill Hops"
run_as "$FARM_D_KEY" "$DEMO/12-create-farm.sh"
export DEMO_CROP=1
run_as "$FARM_D_KEY" "$DEMO/12b-set-crop.sh"

# Resolve Pub A address for mint target without printing keys.
export KEYNAME="$PUB_A_KEY"
# shellcheck disable=SC1091
. "$DEMO/common.sh"
PUB_A_ADDR=$(resolve_signer)
export DEMO_TO="$PUB_A_ADDR" DEMO_SEED=42 DEMO_VID_FILE="${DEMO_VID_FILE:-/tmp/tavern-demo-vid.txt}"

run_as "$ADMIN_KEY" "$DEMO/20-mint-villager.sh"
run_as "$PUB_A_KEY" "$DEMO/21-assign-crew.sh"
run_as "$PUB_A_KEY" "$DEMO/22-day-off.sh"

export DEMO_GOOD=1 DEMO_QTY=10
run_as "$PUB_A_KEY" "$DEMO/30-buy-good.sh"

run_as "$FARM_C_KEY" "$DEMO/50-settle.sh"
export DEMO_GOOD=1 DEMO_QTY=5
run_as "$FARM_C_KEY" "$DEMO/31-sell-good.sh"

export DEMO_ITEM=neon DEMO_SEND_UGNOT=2000000
run_as "$PUB_A_KEY" "$DEMO/40-buy-item.sh"

run_as "$PUB_A_KEY" "$DEMO/50-settle.sh"
run_as "$PUB_B_KEY" "$DEMO/50-settle.sh"
run_as "$FARM_D_KEY" "$DEMO/50-settle.sh"

sh "$DEMO/print-table.sh"
echo "=== demo-data sequence finished MODE=$MODE ==="
