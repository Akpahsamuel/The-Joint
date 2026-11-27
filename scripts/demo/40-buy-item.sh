#!/bin/sh
# Demo player: BuyItem with exact ugnot send (neon|floor|pack).
# Env: DEMO_ITEM (default neon), DEMO_SEND_UGNOT (default 2000000 for neon)
# Prices: neon 2 GNOT, floor 5 GNOT, pack 3 GNOT.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

ITEM="${DEMO_ITEM:-neon}"
case "$ITEM" in
neon) SEND="${DEMO_SEND_UGNOT:-2000000}" ;;
floor) SEND="${DEMO_SEND_UGNOT:-5000000}" ;;
pack) SEND="${DEMO_SEND_UGNOT:-3000000}" ;;
*)
	echo "error: DEMO_ITEM must be neon, floor, or pack" >&2
	exit 2
	;;
esac

echo "ACTION: BuyItem($ITEM) -send ${SEND}ugnot  # MODE=$MODE; pot gets PotBps of payment"
run_call "BuyItem-$ITEM" "$GAS_SMOKE" \
	-func BuyItem \
	-args "$ITEM" \
	-send "${SEND}ugnot"

demo_qeval "PotNow" "PotNow()"
