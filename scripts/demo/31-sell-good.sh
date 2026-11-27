#!/bin/sh
# Demo farm: SellGood to Town Farm (70% of market), within daily caps.
# Env: DEMO_GOOD (default 1 grain), DEMO_QTY (default 5)
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

GOOD="${DEMO_GOOD:-1}"
QTY="${DEMO_QTY:-5}"
echo "ACTION: SellGood($GOOD, $QTY)  # farms only; TownFarmBuyBps=7000"
run_call "SellGood" "$GAS_SMOKE" -func SellGood -args "$GOOD" -args "$QTY"
