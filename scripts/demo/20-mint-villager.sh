#!/bin/sh
# Admin: MintVillager(to, seed). For demo crew setup (shop pack is the player path).
# Env: DEMO_TO (bech32 of pub owner), DEMO_SEED (default 42)
# After mint, writes villagers.Count() to DEMO_VID_FILE (default /tmp/tavern-demo-vid.txt).
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

: "${DEMO_TO:?set DEMO_TO to the pub owner address}"
SEED="${DEMO_SEED:-42}"
VID_FILE="${DEMO_VID_FILE:-/tmp/tavern-demo-vid.txt}"

echo "ACTION: MintVillager to=$DEMO_TO seed=$SEED (admin only)"
run_call "MintVillager" "$GAS_SMOKE" -func MintVillager -args "$DEMO_TO" -args "$SEED"

# Query Count on a fresh stdin so a password pipe cannot confuse the parser.
after=$(query_villager_count </dev/null)
echo "villagers.Count after=$after"
if [ -n "$after" ] && [ "$after" != "0" ]; then
	printf "%s\n" "$after" >"$VID_FILE"
	echo "wrote villager id $after to $VID_FILE"
else
	# First mint on a fresh realm is id 1.
	printf "1\n" >"$VID_FILE"
	echo "warning: Count parse empty; assuming id 1 in $VID_FILE" >&2
fi
demo_qeval_villagers "Count" "Count()" </dev/null || true
