#!/bin/sh
# Demo farm: SetCrop. Env: DEMO_CROP (0=grain, 1=hops)
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

: "${DEMO_CROP:?set DEMO_CROP (0=grain, 1=hops)}"
echo "ACTION: SetCrop($DEMO_CROP)"
run_call "SetCrop" "$GAS_SMOKE" -func SetCrop -args "$DEMO_CROP"
