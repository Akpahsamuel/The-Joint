#!/bin/sh
# Preflight: RPC, balance, build tree, package names. No signing.
# Required env: KEYNAME NS. Optional: CHAINID REMOTE KEYHOME VER.
set -eu
. "$(dirname "$0")/common.sh"

export PATH="${HOME}/.gno/bin:${PATH:-}"
: "${GNOROOT:=${HOME}/.gno/src/gno}"
export GNOROOT

echo "=== Tavern Town deploy preflight ==="
print_paths
require_deploy_tree

echo "--- RPC status ---"
status_url="${REMOTE}"
case "$status_url" in
http://* | https://*) ;;
*) status_url="http://${status_url}" ;;
esac
curl -sf "${status_url%/}/status" | head -c 2000 || {
	echo "RPC status fetch failed for $status_url" >&2
	exit 1
}
echo ""
echo ""

echo "--- expected chain id: $CHAINID ---"
net=$(curl -sf "${status_url%/}/status" 2>/dev/null | tr -d '\n' | sed -n 's/.*"network"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1 || true)
if [ -n "$net" ]; then
	echo "RPC network: $net"
	if [ "$net" != "$CHAINID" ]; then
		echo "WARNING: RPC network '$net' != CHAINID '$CHAINID'" >&2
	fi
else
	echo "could not parse network from /status (continue; check manually)"
fi

echo ""
echo "--- gas price ---"
gnokey_query auth/gasprice || true

echo ""
echo "--- owner / signer ---"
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
if [ -z "$addr" ]; then
	echo "could not resolve KEYNAME=$KEYNAME to an address from gnokey list" >&2
	echo "set SIGNER_ADDR=g1... or ensure KEYNAME matches a key name" >&2
	exit 1
fi
echo "signer address: $addr"
if [ "$NS" != "$addr" ]; then
	echo "NOTE: NS ($NS) differs from signer ($addr)."
	echo "For Onyx the usual choice is NS=<owner address> and KEYNAME=<owner key>."
fi

echo ""
echo "--- bank balance ---"
gnokey_query "bank/balances/$addr" || true

echo ""
echo "--- auth account (sequence) ---"
gnokey_query "auth/accounts/$addr" || true

echo ""
echo "--- deposit estimate (from measured bytes, 100 ugnot/byte) ---"
echo "townmath ~4.99 GNOT | villagers ~3.98 GNOT | town ~21.85 GNOT | townexample ~measure"
echo "full deploy locks about ~31+ GNOT (townexample extra). Owner wallet ~300 GNOT."
echo ""
echo "MODE=$MODE (use MODE=simulate first, then MODE=broadcast)."
echo "Preflight OK if the build tree exists, paths look right, and the balance covers ~35 GNOT."
