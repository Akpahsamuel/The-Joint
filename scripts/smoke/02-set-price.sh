#!/bin/sh
# Smoke: SetPrice.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

PRICE="${PRICE_CG:-700}"
run_call "SetPrice" "$GAS_SMOKE" -func SetPrice -args "$PRICE"
