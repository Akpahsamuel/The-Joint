#!/bin/sh
# Smoke: Settle at 27M gas-wanted (gameplay guard).
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

owner=$(resolve_signer)
run_call "Settle" "$GAS_SETTLE" -func Settle -args "$owner"
