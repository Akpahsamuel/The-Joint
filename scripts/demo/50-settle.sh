#!/bin/sh
# Settle(owner). Default owner = signer. Use GAS_SETTLE (27M) for full-crew catch-up.
# Env: DEMO_OWNER (optional bech32); omit to settle self.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

OWNER="${DEMO_OWNER:-}"
if [ -z "$OWNER" ]; then
	OWNER=$(resolve_signer)
fi
echo "ACTION: Settle($OWNER)  # gas-wanted default $GAS_SETTLE"
run_call "Settle" "$GAS_SETTLE" -func Settle -args "$OWNER"
