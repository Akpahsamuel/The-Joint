#!/bin/sh
# Deploy town realm (largest). MODE=simulate|broadcast. gas-wanted >= 250M.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"
require_deploy_tree

fee=$(fee_for "$GAS_TOWN")
run_gnokey "deploy town" \
	maketx addpkg \
	-pkgpath "$TOWN_PATH" \
	-pkgdir "$TOWN_DIR" \
	-gas-fee "$fee" \
	-gas-wanted "$GAS_TOWN" \
	-max-deposit "$MAX_DEPOSIT" \
	-chainid "$CHAINID" \
	"$KEYNAME"
echo "Next: wait for confirmation, re-check sequence, then 04-deploy-townexample.sh"
