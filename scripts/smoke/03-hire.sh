#!/bin/sh
# Smoke: Hire (costs 12000 cg; start gold is 24000).
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

run_call "Hire" "$GAS_SMOKE" -func Hire
