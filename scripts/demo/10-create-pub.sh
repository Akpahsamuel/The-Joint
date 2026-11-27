#!/bin/sh
# Demo player: CreateTavern only (one gnokey call — pair with 10b-set-price.sh).
# Env: DEMO_PUB_NAME (default "Amber Arms")
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

NAME="${DEMO_PUB_NAME:-Amber Arms}"
echo "ACTION: CreateTavern(\"$NAME\") as KEYNAME=$KEYNAME (throwaway demo account when used for video)"
run_call "CreateTavern" "$GAS_SMOKE" -func CreateTavern -args "$NAME"
owner=$(resolve_signer)
demo_qeval "GetTavern" "GetTavern(\"${owner}\")"
