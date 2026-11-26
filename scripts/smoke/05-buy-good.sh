#!/bin/sh
# Smoke: BuyGood grain (good=1) qty=1 from Town Farm.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

GOOD="${BUY_GOOD:-1}"
QTY="${BUY_QTY:-1}"
run_call "BuyGood" "$GAS_SMOKE" -func BuyGood -args "$GOOD" -args "$QTY"
