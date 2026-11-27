#!/bin/sh
# Demo pub owner: DayOff(villager id) — crew member rests.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

VID="${DEMO_VID:-}"
if [ -z "$VID" ] && [ -f "${DEMO_VID_FILE:-/tmp/tavern-demo-vid.txt}" ]; then
	VID=$(cat "${DEMO_VID_FILE:-/tmp/tavern-demo-vid.txt}")
fi
: "${VID:?set DEMO_VID or DEMO_VID_FILE}"

echo "ACTION: DayOff($VID)"
run_call "DayOff" "$GAS_SMOKE" -func DayOff -args "$VID"
