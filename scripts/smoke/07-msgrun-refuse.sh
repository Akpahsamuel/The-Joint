#!/bin/sh
# Smoke: MsgRun (gnokey maketx run) that crosses into CreateTavern.
# Must be REFUSED by IsUserCall with the exact panic text.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

tmpdir=$(mktemp -d)
trap 'rm -rf "$tmpdir"' EXIT

cat >"$tmpdir/main.gno" <<EOF
package main

import (
	town "$TOWN_PATH"
)

func main(cur realm) {
	town.CreateTavern(cross(cur), "Nope")
}
EOF

fee=$(fee_for "$GAS_SMOKE")
out=$(mktemp)
echo ""
echo "======== MsgRun CreateTavern (must refuse) MODE=$MODE ========"
echo "script:"
cat "$tmpdir/main.gno"
echo ""

sim=$(simulate_mode_arg)
set +e
if [ -n "${KEYHOME:-}" ] && [ "${GNOKEY_INSECURE_STDIN:-0}" = "1" ]; then
	gnokey -home "$KEYHOME" -insecure-password-stdin -remote "$REMOTE" \
		maketx run -simulate "$sim" \
		-gas-fee "$fee" \
		-gas-wanted "$GAS_SMOKE" \
		-max-deposit "$MAX_DEPOSIT" \
		-chainid "$CHAINID" \
		"$KEYNAME" \
		"$tmpdir/main.gno" >"$out" 2>&1
elif [ -n "${KEYHOME:-}" ]; then
	gnokey -home "$KEYHOME" -remote "$REMOTE" \
		maketx run -simulate "$sim" \
		-gas-fee "$fee" \
		-gas-wanted "$GAS_SMOKE" \
		-max-deposit "$MAX_DEPOSIT" \
		-chainid "$CHAINID" \
		"$KEYNAME" \
		"$tmpdir/main.gno" >"$out" 2>&1
elif [ "${GNOKEY_INSECURE_STDIN:-0}" = "1" ]; then
	gnokey -insecure-password-stdin -remote "$REMOTE" \
		maketx run -simulate "$sim" \
		-gas-fee "$fee" \
		-gas-wanted "$GAS_SMOKE" \
		-max-deposit "$MAX_DEPOSIT" \
		-chainid "$CHAINID" \
		"$KEYNAME" \
		"$tmpdir/main.gno" >"$out" 2>&1
else
	gnokey -remote "$REMOTE" \
		maketx run -simulate "$sim" \
		-gas-fee "$fee" \
		-gas-wanted "$GAS_SMOKE" \
		-max-deposit "$MAX_DEPOSIT" \
		-chainid "$CHAINID" \
		"$KEYNAME" \
		"$tmpdir/main.gno" >"$out" 2>&1
fi
rc=$?
set -e
cat "$out"

gs=$(parse_gas_storage "$out")
gas=$(printf '%s\n' "$gs" | cut -f1)
delta=$(printf '%s\n' "$gs" | cut -f2)

expect="town: CreateTavern must be a direct user call"
if grep -q "$expect" "$out"; then
	echo "REFUSAL OK: found expected text: $expect"
	append_result "MsgRun-refuse" "$gas" "$delta" "refused:$expect"
	rm -f "$out"
	exit 0
fi

if grep -qi 'run_submitters\|not allowed\|unauthorized\|permission\|submitter' "$out"; then
	echo "MsgRun blocked before realm (chain policy). Exact error above."
	append_result "MsgRun-refuse" "$gas" "$delta" "blocked-before-realm"
	rm -f "$out"
	exit 0
fi

echo "UNEXPECTED: MsgRun did not show the expected refusal text. rc=$rc" >&2
append_result "MsgRun-refuse" "$gas" "$delta" "UNEXPECTED"
rm -f "$out"
exit 1
