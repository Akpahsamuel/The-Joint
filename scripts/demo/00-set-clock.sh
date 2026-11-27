#!/bin/sh
# Admin: SetSecondsPerGameHour. Demo default 10 (minimum allowed).
# KEYNAME must be town Admin(). Disclose that the clock is sped up for the demo.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

SEC="${DEMO_SECONDS_PER_GAME_HOUR:-10}"
echo "ACTION: SetSecondsPerGameHour($SEC)  # honest demo setting; min 10, default in code is 60"
run_call "SetSecondsPerGameHour" "$GAS_SMOKE" -func SetSecondsPerGameHour -args "$SEC"
demo_qeval "GetParams" "GetParams()"
