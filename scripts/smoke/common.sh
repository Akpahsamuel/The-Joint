#!/bin/sh
# Shared helpers for Tavern Town smoke scripts (post-deploy).
# Uses the same env as deploy: KEYNAME NS CHAINID REMOTE KEYHOME MODE VER.
# Never prints key material.
# shellcheck shell=sh

set -eu

_smoke_dir=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
# shellcheck disable=SC1091
. "$_smoke_dir/../deploy/common.sh"

GAS_SMOKE="${GAS_SMOKE:-40000000}"
GAS_SETTLE="${GAS_SETTLE:-27000000}"
SHOP_NEON_UGNOT="${SHOP_NEON_UGNOT:-2000000}"

RESULTS_FILE="${RESULTS_FILE:-}"

append_result() {
	step=$1
	gas=$2
	delta=$3
	note=$4
	if [ -n "$RESULTS_FILE" ]; then
		printf '%s\t%s\t%s\t%s\n' "$step" "$gas" "$delta" "$note" >>"$RESULTS_FILE"
	fi
	echo "RESULT: step=$step gas=$gas storage=$delta note=$note"
}

parse_gas_storage() {
	file=$1
	gas=$(sed -n 's/.*GAS USED:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$file" | head -n 1 || true)
	delta=$(sed -n 's/.*STORAGE DELTA:[[:space:]]*\([-0-9][0-9]*\).*/\1/p' "$file" | head -n 1 || true)
	if [ -z "$gas" ]; then
		gas="?"
	fi
	if [ -z "$delta" ]; then
		delta="?"
	fi
	printf '%s\t%s\n' "$gas" "$delta"
}

run_call() {
	# run_call <label> <gas_wanted> [call flags: -func ... -args ...]
	label=$1
	wanted=$2
	shift 2
	fee=$(fee_for "$wanted")
	out=$(mktemp)
	echo ""
	echo "======== $label (MODE=$MODE) ========"
	sim=$(simulate_mode_arg)
	# -simulate is a maketx flag (after "maketx call"), not a global gnokey flag.
	# Do not toggle set -e here: it is shared with the caller in POSIX sh, and
	# leaving it on would abort a smoke step that expects a non-zero rc.
	rc=0
	if [ -n "${KEYHOME:-}" ] && [ "${GNOKEY_INSECURE_STDIN:-0}" = "1" ]; then
		gnokey -home "$KEYHOME" -insecure-password-stdin -remote "$REMOTE" \
			maketx call -simulate "$sim" \
			-pkgpath "$TOWN_PATH" \
			-gas-fee "$fee" \
			-gas-wanted "$wanted" \
			-max-deposit "$MAX_DEPOSIT" \
			-chainid "$CHAINID" \
			"$@" \
			"$KEYNAME" >"$out" 2>&1 || rc=$?
	elif [ -n "${KEYHOME:-}" ]; then
		gnokey -home "$KEYHOME" -remote "$REMOTE" \
			maketx call -simulate "$sim" \
			-pkgpath "$TOWN_PATH" \
			-gas-fee "$fee" \
			-gas-wanted "$wanted" \
			-max-deposit "$MAX_DEPOSIT" \
			-chainid "$CHAINID" \
			"$@" \
			"$KEYNAME" >"$out" 2>&1 || rc=$?
	elif [ "${GNOKEY_INSECURE_STDIN:-0}" = "1" ]; then
		gnokey -insecure-password-stdin -remote "$REMOTE" \
			maketx call -simulate "$sim" \
			-pkgpath "$TOWN_PATH" \
			-gas-fee "$fee" \
			-gas-wanted "$wanted" \
			-max-deposit "$MAX_DEPOSIT" \
			-chainid "$CHAINID" \
			"$@" \
			"$KEYNAME" >"$out" 2>&1 || rc=$?
	else
		gnokey -remote "$REMOTE" \
			maketx call -simulate "$sim" \
			-pkgpath "$TOWN_PATH" \
			-gas-fee "$fee" \
			-gas-wanted "$wanted" \
			-max-deposit "$MAX_DEPOSIT" \
			-chainid "$CHAINID" \
			"$@" \
			"$KEYNAME" >"$out" 2>&1 || rc=$?
	fi
	# gnokey sometimes exits 0 on a DeliverTx panic — treat Error/panic as failure.
	if [ "$rc" -eq 0 ] && grep -qE '^--= Error =--|VM panic:|signature verification failed' "$out"; then
		rc=1
	fi
	cat "$out"
	gs=$(parse_gas_storage "$out")
	gas=$(printf '%s\n' "$gs" | cut -f1)
	delta=$(printf '%s\n' "$gs" | cut -f2)
	rm -f "$out"
	append_result "$label" "$gas" "$delta" "rc=$rc"
	return "$rc"
}

resolve_signer() {
	addr="${SIGNER_ADDR:-}"
	if [ -z "$addr" ]; then
		if [ -n "${KEYHOME:-}" ]; then
			addr=$(gnokey list -home "$KEYHOME" 2>/dev/null | sed -n "s/^[*0-9. ]*${KEYNAME} (local) - addr: \(g1[a-z0-9]*\).*/\1/p" | head -n 1 || true)
		else
			addr=$(gnokey list 2>/dev/null | sed -n "s/^[*0-9. ]*${KEYNAME} (local) - addr: \(g1[a-z0-9]*\).*/\1/p" | head -n 1 || true)
		fi
	fi
	if [ -z "$addr" ]; then
		case "$KEYNAME" in
		g1*) addr=$KEYNAME ;;
		esac
	fi
	: "${addr:?set SIGNER_ADDR or a resolvable KEYNAME}"
	printf '%s\n' "$addr"
}
