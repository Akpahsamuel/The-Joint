#!/bin/sh
# Deploy townmath (pure formulas). MODE=simulate|broadcast.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"
require_deploy_tree

fee=$(fee_for "$GAS_TOWNMATH")
run_gnokey "deploy townmath" \
	maketx addpkg \
	-pkgpath "$TOWNMATH_PATH" \
	-pkgdir "$TOWNMATH_DIR" \
	-gas-fee "$fee" \
	-gas-wanted "$GAS_TOWNMATH" \
	-max-deposit "$MAX_DEPOSIT" \
	-chainid "$CHAINID" \
	"$KEYNAME"
echo "Next: wait for confirmation, re-check sequence, then 02-deploy-villagers.sh"
