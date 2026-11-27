#!/bin/sh
# Shared helpers for The Joint deploy scripts.
# Never prints key material. gnokey prompts for the password on the terminal
# unless GNOKEY_INSECURE_STDIN=1 (throwaway rehearsal only).
# shellcheck shell=sh

set -eu

: "${KEYNAME:?set KEYNAME to the gnokey account name that will sign}"
: "${NS:?set NS to the package namespace (usually the owner bech32 address, lowercase)}"
: "${CHAINID:=onyx-1}"
: "${REMOTE:=https://rpc.onyx.testnets.gno.land:443}"
: "${MODE:=simulate}"
: "${VER:=v1}"

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
DEPLOY_TREE="${DEPLOY_TREE:-$ROOT/build/${NS}-${VER}-deploy}"

TOWNMATH_PATH="gno.land/p/${NS}/townmath"
VILLAGERS_PATH="gno.land/r/${NS}/villagers${VER}"
# Deployed names (setns.sh): joint<ver>, jointexample<ver> — not town<ver>.
TOWN_PATH="gno.land/r/${NS}/joint${VER}"
TOWNEXAMPLE_PATH="gno.land/r/${NS}/jointexample${VER}"

TOWNMATH_DIR="$DEPLOY_TREE/p/joint/townmath"
VILLAGERS_DIR="$DEPLOY_TREE/r/joint/villagers${VER}"
TOWN_DIR="$DEPLOY_TREE/r/joint/joint${VER}"
TOWNEXAMPLE_DIR="$DEPLOY_TREE/r/joint/jointexample${VER}"

# Gas wanted (measured local + margin). Town needs >= 250M after JSON routes.
GAS_TOWNMATH="${GAS_TOWNMATH:-60000000}"
GAS_VILLAGERS="${GAS_VILLAGERS:-60000000}"
GAS_TOWN="${GAS_TOWN:-250000000}"
GAS_TOWNEXAMPLE="${GAS_TOWNEXAMPLE:-40000000}"
GAS_SETTLE="${GAS_SETTLE:-27000000}"
GAS_CALL="${GAS_CALL:-40000000}"
MAX_DEPOSIT="${MAX_DEPOSIT:-1000000000ugnot}"

simulate_mode_arg() {
	case "$MODE" in
	simulate) printf '%s\n' only ;;
	broadcast) printf '%s\n' skip ;;
	*)
		echo "error: MODE must be simulate or broadcast (got '$MODE')" >&2
		exit 2
		;;
	esac
}

fee_for() {
	# 1 ugnot per 1000 gas (Onyx / findings).
	wanted=$1
	fee=$((wanted / 1000))
	if [ "$fee" -lt 1 ]; then
		fee=1
	fi
	printf '%s\n' "${fee}ugnot"
}

run_gnokey() {
	# Usage: run_gnokey <label> maketx <verb> [verb-flags...] <keyname>
	# Global (before maketx): -home, -insecure-password-stdin, -remote
	# Verb flags (after maketx <verb>): -simulate, -chainid, -gas-*, …
	# KEYHOME is always quoted (may contain spaces).
	label=$1
	shift
	sim=$(simulate_mode_arg)
	echo ""
	echo "======== $label (MODE=$MODE CHAINID=$CHAINID) ========"

	# $@ is: maketx <verb> <flags...> <keyname>
	# Insert -simulate / -remote after the verb (index 2).
	if [ "$#" -lt 3 ]; then
		echo "error: run_gnokey needs: maketx <verb> ... <keyname>" >&2
		exit 2
	fi
	_cmd=$1
	_verb=$2
	shift 2
	# remaining: verb-flags... keyname
	_out=$(mktemp)
	_rc=0
	if [ -n "${KEYHOME:-}" ] && [ "${GNOKEY_INSECURE_STDIN:-0}" = "1" ]; then
		gnokey -home "$KEYHOME" -insecure-password-stdin -remote "$REMOTE" \
			"$_cmd" "$_verb" -simulate "$sim" "$@" >"$_out" 2>&1 || _rc=$?
	elif [ -n "${KEYHOME:-}" ]; then
		gnokey -home "$KEYHOME" -remote "$REMOTE" \
			"$_cmd" "$_verb" -simulate "$sim" "$@" >"$_out" 2>&1 || _rc=$?
	elif [ "${GNOKEY_INSECURE_STDIN:-0}" = "1" ]; then
		gnokey -insecure-password-stdin -remote "$REMOTE" \
			"$_cmd" "$_verb" -simulate "$sim" "$@" >"$_out" 2>&1 || _rc=$?
	else
		gnokey -remote "$REMOTE" \
			"$_cmd" "$_verb" -simulate "$sim" "$@" >"$_out" 2>&1 || _rc=$?
	fi
	cat "$_out"
	if [ "$_rc" -eq 0 ] && grep -qE '^--= Error =--|VM panic:|signature verification failed|type check failed|invalid gno package' "$_out"; then
		_rc=1
	fi
	rm -f "$_out"
	return "$_rc"
}

# query helpers (no signing); quote -home / -remote
gnokey_query() {
	if [ -n "${KEYHOME:-}" ]; then
		gnokey query -home "$KEYHOME" -remote "$REMOTE" "$@"
	else
		gnokey query -remote "$REMOTE" "$@"
	fi
}

print_paths() {
	echo "NS=$NS VER=$VER"
	echo "DEPLOY_TREE=$DEPLOY_TREE"
	echo "townmath:     $TOWNMATH_PATH"
	echo "  pkgdir:     $TOWNMATH_DIR"
	echo "villagers:    $VILLAGERS_PATH"
	echo "  pkgdir:     $VILLAGERS_DIR"
	echo "town:         $TOWN_PATH"
	echo "  pkgdir:     $TOWN_DIR"
	echo "townexample:  $TOWNEXAMPLE_PATH"
	echo "  pkgdir:     $TOWNEXAMPLE_DIR"
	echo ""
	echo "Package names are IMMUTABLE. A new version suffix pays the deposit again."
	echo "Double-check the four paths above before the first broadcast."
}

require_deploy_tree() {
	if [ ! -d "$DEPLOY_TREE" ]; then
		echo "error: missing $DEPLOY_TREE" >&2
		echo "run: sh scripts/setns.sh $NS $VER" >&2
		exit 1
	fi
	if [ -d "$DEPLOY_TREE/tests" ]; then
		echo "error: deploy tree still has tests/ — refuse to deploy" >&2
		exit 1
	fi
	if find "$DEPLOY_TREE" -type f \( -name '*_test.gno' -o -name '*_filetest.gno' \) | grep -q .; then
		echo "error: deploy tree contains *_test.gno files" >&2
		exit 1
	fi
	for d in "$TOWNMATH_DIR" "$VILLAGERS_DIR" "$TOWN_DIR" "$TOWNEXAMPLE_DIR"; do
		if [ ! -d "$d" ]; then
			echo "error: missing package dir $d" >&2
			exit 1
		fi
	done
}

query_account_sequence() {
	addr=$1
	gnokey_query "auth/accounts/$addr" 2>/dev/null | sed -n 's/.*sequence:[[:space:]]*\([0-9][0-9]*\).*/\1/p' | head -n 1 || true
}

wait_for_sequence_bump() {
	addr=$1
	before=$2
	i=0
	while [ "$i" -lt 30 ]; do
		now=$(query_account_sequence "$addr")
		if [ -n "$now" ] && [ -n "$before" ] && [ "$now" -gt "$before" ] 2>/dev/null; then
			echo "sequence advanced: $before -> $now"
			return 0
		fi
		if [ -n "$now" ] && [ -z "$before" ]; then
			echo "sequence now: $now"
			return 0
		fi
		i=$((i + 1))
		sleep 2
	done
	echo "warning: could not confirm sequence bump (before='$before' now='${now:-}')" >&2
	return 1
}
