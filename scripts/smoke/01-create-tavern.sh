#!/bin/sh
# Smoke: CreateTavern. KEYNAME = smoke key (funded separately).
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

NAME="${TAVERN_NAME:-Smoke Inn}"
run_call "CreateTavern" "$GAS_SMOKE" -func CreateTavern -args "$NAME"
