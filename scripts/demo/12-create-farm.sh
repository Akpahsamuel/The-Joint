#!/bin/sh
# Demo player: CreateFarm only (pair with 12b-set-crop.sh if needed).
# Env: DEMO_FARM_NAME (default "River Plots")
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

NAME="${DEMO_FARM_NAME:-River Plots}"
echo "ACTION: CreateFarm(\"$NAME\") as KEYNAME=$KEYNAME (throwaway demo account when used for video)"
run_call "CreateFarm" "$GAS_SMOKE" -func CreateFarm -args "$NAME"
owner=$(resolve_signer)
demo_qeval "GetTavern-farm" "GetTavern(\"${owner}\")"
