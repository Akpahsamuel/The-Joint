#!/bin/sh
# Shared helpers for Tavern Town demo-data scripts.
# Env (same as deploy/smoke): KEYNAME NS CHAINID REMOTE KEYHOME MODE VER
# Never prints key material. Never puts a password on the command line.
# shellcheck shell=sh

set -eu

_demo_dir=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
# shellcheck disable=SC1091
. "$_demo_dir/../smoke/common.sh"

# KEYNAME is a gnokey account name only — never print key material.
echo "NOTE: signing as KEYNAME='$KEYNAME' (MODE=${MODE:-?} NS=${NS:-?})."

demo_qeval() {
	label=$1
	expr=$2
	echo "---- qeval $label ----"
	gnokey_query vm/qeval -data "${TOWN_PATH}.${expr}" || true
}

demo_qeval_villagers() {
	label=$1
	expr=$2
	echo "---- qeval $label ----"
	gnokey_query vm/qeval -data "${VILLAGERS_PATH}.${expr}" || true
}

# Last minted villager id = Count() after MintVillager (decimal string).
query_villager_count() {
	out=$(mktemp)
	# Keep stdin closed so a password pipe on the parent cannot be drained.
	gnokey_query vm/qeval -data "${VILLAGERS_PATH}.Count()" >"$out" 2>&1 </dev/null || true
	# Typical: (3 int) or (3 int64)
	n=$(sed -n 's/.*(\([0-9][0-9]*\) int.*/\1/p' "$out" | head -n 1 || true)
	rm -f "$out"
	printf '%s\n' "${n:-}"
}
