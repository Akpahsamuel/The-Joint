#!/bin/sh
# Call villagers.SetTown with the exact deployed town path (must start gno.land/r/).
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

case "$TOWN_PATH" in
gno.land/r/*) ;;
*)
	echo "error: town path must start with gno.land/r/ (got $TOWN_PATH)" >&2
	exit 1
	;;
esac

fee=$(fee_for "$GAS_CALL")
run_gnokey "villagers.SetTown($TOWN_PATH)" \
	maketx call \
	-pkgpath "$VILLAGERS_PATH" \
	-func SetTown \
	-args "$TOWN_PATH" \
	-gas-fee "$fee" \
	-gas-wanted "$GAS_CALL" \
	-max-deposit "$MAX_DEPOSIT" \
	-chainid "$CHAINID" \
	"$KEYNAME"
echo "Next: 06-postcheck.sh (queries only)"
