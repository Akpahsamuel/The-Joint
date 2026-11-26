#!/bin/sh
# Deploy townexample (adoption demo). MODE=simulate|broadcast.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"
require_deploy_tree

fee=$(fee_for "$GAS_TOWNEXAMPLE")
run_gnokey "deploy townexample" \
	maketx addpkg \
	-pkgpath "$TOWNEXAMPLE_PATH" \
	-pkgdir "$TOWNEXAMPLE_DIR" \
	-gas-fee "$fee" \
	-gas-wanted "$GAS_TOWNEXAMPLE" \
	-max-deposit "$MAX_DEPOSIT" \
	-chainid "$CHAINID" \
	"$KEYNAME"
echo "Next: wait for confirmation, then 05-set-town.sh"
