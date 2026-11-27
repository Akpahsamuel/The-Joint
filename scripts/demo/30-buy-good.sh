#!/bin/sh
# Demo pub: BuyGood from Town Farm (good index, qty).
# Good: 0=ale (not sold by TF), 1=grain, 2=hops, 3=mead (not sold).
# Env: DEMO_GOOD (default 1), DEMO_QTY (default 10)
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

GOOD="${DEMO_GOOD:-1}"
QTY="${DEMO_QTY:-10}"
echo "ACTION: BuyGood($GOOD, $QTY)  # Town Farm sell ramp starts at 130% of market"
run_call "BuyGood" "$GAS_SMOKE" -func BuyGood -args "$GOOD" -args "$QTY"
demo_qeval "GoodPriceCg" "GoodPriceCg(${GOOD})"
