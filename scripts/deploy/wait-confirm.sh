#!/bin/sh
# After a successful broadcast: wait until the signer account sequence advances.
# Usage: SIGNER_ADDR=g1... KEYNAME=... ./wait-confirm.sh [before_sequence]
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

before="${1:-}"
if [ -z "$before" ]; then
	before=$(query_account_sequence "$addr")
	echo "current sequence: ${before:-unknown}"
	echo "re-query after your broadcast confirms, or pass the pre-tx sequence as \$1"
fi

echo "waiting for sequence > ${before:-0} on $addr ..."
if wait_for_sequence_bump "$addr" "${before:-0}"; then
	echo "confirmed."
	gnokey_query "auth/accounts/$addr" || true
	exit 0
fi
echo "timed out waiting for sequence bump. Re-query manually:" >&2
echo "  gnokey query auth/accounts/$addr -remote $REMOTE" >&2
exit 1
