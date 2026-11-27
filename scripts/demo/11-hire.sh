#!/bin/sh
# Demo player: Hire (12000 cg, once per pub).
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

echo "ACTION: Hire()  # 12000 centigold"
run_call "Hire" "$GAS_SMOKE" -func Hire
