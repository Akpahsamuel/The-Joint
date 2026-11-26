#!/bin/sh
# Post-deploy queries only (no signing). Checks Admin, GetTown, Render, params.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

addr="${SIGNER_ADDR:-}"
if [ -z "$addr" ]; then
	if [ -n "${KEYHOME:-}" ]; then
		addr=$(gnokey list -home "$KEYHOME" 2>/dev/null | sed -n "s/^[*0-9. ]*${KEYNAME} (local) - addr: \(g1[a-z0-9]*\).*/\1/p" | head -n 1 || true)
	else
		addr=$(gnokey list 2>/dev/null | sed -n "s/^[*0-9. ]*${KEYNAME} (local) - addr: \(g1[a-z0-9]*\).*/\1/p" | head -n 1 || true)
	fi
fi
: "${addr:?set SIGNER_ADDR or a resolvable KEYNAME}"

echo "=== post-deploy checks (queries) ==="
echo "expected admin / deployer: $addr"
echo "expected GetTown: $TOWN_PATH"
echo ""

qeval() {
	label=$1
	data=$2
	echo "---- $label ----"
	gnokey_query vm/qeval -data "$data" || true
	echo ""
}

qrender() {
	label=$1
	data=$2
	echo "---- $label ----"
	gnokey_query vm/qrender -data "$data" || true
	echo ""
}

qeval "town.Admin()" "${TOWN_PATH}.Admin()"
qeval "villagers.Admin()" "${VILLAGERS_PATH}.Admin()"
qeval "villagers.GetTown()" "${VILLAGERS_PATH}.GetTown()"
qeval "town.GetParams()" "${TOWN_PATH}.GetParams()"
qeval "town.GoodPriceCg(0) ale" "${TOWN_PATH}.GoodPriceCg(0)"
qrender "Render(\"\")" "${TOWN_PATH}:"
qrender "Render(\"api/town\")" "${TOWN_PATH}:api/town"
qrender "townexample Render" "${TOWNEXAMPLE_PATH}:"

echo "Manual checks:"
echo "  1. Admin() for town and villagers must equal the intended owner (not the empty/noKeyAdmin fallback)."
echo "     If you used one key per package locally, town and villagers admins differ — on Onyx use one owner key."
echo "  2. GetTown() must equal exactly: $TOWN_PATH"
echo "  3. Render(\"\") is markdown; Render(\"api/town\") is JSON with hour/market/shop."
echo "  4. If Admin is wrong, the deploy key was not the expected owner — stop and report."
