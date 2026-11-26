#!/bin/sh
# Smoke: BuyItem neon — forced simulate only (no spend).
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

fee=$(fee_for "$GAS_SMOKE")
out=$(mktemp)
echo ""
echo "======== BuyItem neon (SIMULATE ONLY, no spend) ========"

set +e
if [ -n "${KEYHOME:-}" ] && [ "${GNOKEY_INSECURE_STDIN:-0}" = "1" ]; then
	gnokey -home "$KEYHOME" -insecure-password-stdin -remote "$REMOTE" \
		maketx call -simulate only \
		-pkgpath "$TOWN_PATH" \
		-func BuyItem \
		-args neon \
		-send "${SHOP_NEON_UGNOT}ugnot" \
		-gas-fee "$fee" \
		-gas-wanted "$GAS_SMOKE" \
		-max-deposit "$MAX_DEPOSIT" \
		-chainid "$CHAINID" \
		"$KEYNAME" >"$out" 2>&1
elif [ -n "${KEYHOME:-}" ]; then
	gnokey -home "$KEYHOME" -remote "$REMOTE" \
		maketx call -simulate only \
		-pkgpath "$TOWN_PATH" \
		-func BuyItem \
		-args neon \
		-send "${SHOP_NEON_UGNOT}ugnot" \
		-gas-fee "$fee" \
		-gas-wanted "$GAS_SMOKE" \
		-max-deposit "$MAX_DEPOSIT" \
		-chainid "$CHAINID" \
		"$KEYNAME" >"$out" 2>&1
else
	gnokey -remote "$REMOTE" \
		maketx call -simulate only \
		-pkgpath "$TOWN_PATH" \
		-func BuyItem \
		-args neon \
		-send "${SHOP_NEON_UGNOT}ugnot" \
		-gas-fee "$fee" \
		-gas-wanted "$GAS_SMOKE" \
		-max-deposit "$MAX_DEPOSIT" \
		-chainid "$CHAINID" \
		"$KEYNAME" >"$out" 2>&1
fi
rc=$?
set -e
cat "$out"
gs=$(parse_gas_storage "$out")
gas=$(printf '%s\n' "$gs" | cut -f1)
delta=$(printf '%s\n' "$gs" | cut -f2)
rm -f "$out"
append_result "BuyItem-sim" "$gas" "$delta" "simulate-only rc=$rc"
exit 0
