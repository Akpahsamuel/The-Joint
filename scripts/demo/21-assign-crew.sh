#!/bin/sh
# Demo pub owner: AssignVillager(id).
# Env: DEMO_VID or DEMO_VID_FILE (default /tmp/tavern-demo-vid.txt)
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

VID="${DEMO_VID:-}"
if [ -z "$VID" ] && [ -f "${DEMO_VID_FILE:-/tmp/tavern-demo-vid.txt}" ]; then
	VID=$(cat "${DEMO_VID_FILE:-/tmp/tavern-demo-vid.txt}")
fi
: "${VID:?set DEMO_VID or create DEMO_VID_FILE from 20-mint-villager.sh}"

echo "ACTION: AssignVillager($VID)"
run_call "AssignVillager" "$GAS_SMOKE" -func AssignVillager -args "$VID"

owner=$(resolve_signer)
demo_qeval "CrewOf" "CrewOf(\"${owner}\")"
