#!/bin/sh
# Demo player: SetPrice. Env: DEMO_PRICE_CG (required, 200..1200)
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

: "${DEMO_PRICE_CG:?set DEMO_PRICE_CG (200..1200)}"
echo "ACTION: SetPrice($DEMO_PRICE_CG)"
run_call "SetPrice" "$GAS_SMOKE" -func SetPrice -args "$DEMO_PRICE_CG"
