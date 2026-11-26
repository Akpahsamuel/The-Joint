#!/bin/sh
# Deploy villagers realm. MODE=simulate|broadcast.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"
require_deploy_tree

fee=$(fee_for "$GAS_VILLAGERS")
run_gnokey "deploy villagers" \
	maketx addpkg \
	-pkgpath "$VILLAGERS_PATH" \
	-pkgdir "$VILLAGERS_DIR" \
	-gas-fee "$fee" \
	-gas-wanted "$GAS_VILLAGERS" \
	-max-deposit "$MAX_DEPOSIT" \
	-chainid "$CHAINID" \
	"$KEYNAME"
echo "Next: wait for confirmation, re-check sequence, then 03-deploy-town.sh"
