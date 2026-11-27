#!/bin/sh
# TESTNET ONLY convenience wrapper (owner decision): signs deploys with the key whose
# mnemonic is in server/secrets/funder.mnemonic (the same key also sponsors gas for the
# account server). Never prints the mnemonic or the password.
#
# Usage:  sh scripts/deploy/testnet-key.sh import            # one time: import the key into a local keybase
#         sh scripts/deploy/testnet-key.sh run <script> ...  # run a deploy/smoke script signed by that key
#         sh scripts/deploy/testnet-key.sh address           # print the key's public address
#
# Needs DEPLOY_KEYBASE_PASSWORD in server/.env (a password for the local keybase; pick any
# 8+ character string). The keybase lives in .keybase-testnet/ (git-ignored).
# Overrides for rehearsal: ENV_FILE, MNEMONIC_FILE, KEYHOME_DIR.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
ENV_FILE="${ENV_FILE:-$ROOT/server/.env}"
MNEMONIC_FILE="${MNEMONIC_FILE:-$ROOT/server/secrets/funder.mnemonic}"
KEYHOME_DIR="${KEYHOME_DIR:-$ROOT/.keybase-testnet}"
KEYNAME_DEFAULT="deployer"

export PATH="$HOME/.gno/bin:$PATH"
export GNOROOT="${GNOROOT:-$HOME/.gno/src/gno}"

# Read ONLY the keybase password from the env file (never source the whole file, never echo it).
read_password() {
	[ -f "$ENV_FILE" ] || { echo "missing $ENV_FILE" >&2; exit 2; }
	PW=$(sed -n 's/^DEPLOY_KEYBASE_PASSWORD=//p' "$ENV_FILE" | tail -n 1 | sed 's/^"//; s/"$//')
	if [ -z "$PW" ] || [ "${#PW}" -lt 8 ]; then
		echo "Set DEPLOY_KEYBASE_PASSWORD=<8+ characters> in server/.env first." >&2
		exit 2
	fi
}

pw_stream() { while :; do printf '%s\n' "$PW"; done; }

address() {
	gnokey list -home "$KEYHOME_DIR" 2>/dev/null | sed -n "s/.*$KEYNAME_DEFAULT .*addr: \([a-z0-9]*\).*/\1/p" | head -n 1
}

do_import() {
	read_password
	[ -s "$MNEMONIC_FILE" ] || { echo "$MNEMONIC_FILE is empty" >&2; exit 2; }
	mkdir -p "$KEYHOME_DIR"; chmod 700 "$KEYHOME_DIR"
	if [ -n "$(address)" ]; then echo "key '$KEYNAME_DEFAULT' already imported: $(address)"; return 0; fi
	if grep -qE '^[[:space:]]*(0x)?[0-9a-fA-F]{64}[[:space:]]*$' "$MNEMONIC_FILE"; then
		# The file holds a raw 32-byte private key (64 hex characters), which gnokey cannot import directly.
		# Encrypt it into a gnokey armor file with a small Go helper, import that, then delete the armor.
		ARMOR="$KEYHOME_DIR/.key.armor"
		( cd "$ROOT/server" && PATH="/opt/homebrew/bin:/usr/local/go/bin:$PATH" HEXKEY_PASSPHRASE="$PW" \
			go run ./cmd/hexkeyarmor -in "$MNEMONIC_FILE" -out "$ARMOR" >/dev/null 2>"$KEYHOME_DIR/.import.err" ) ||
			{ rm -f "$ARMOR"; echo "armor step failed (see $KEYHOME_DIR/.import.err; it holds no key material)"; exit 1; }
		# decrypt passphrase, then the passphrase to encrypt the keybase entry twice
		{ printf '%s\n%s\n%s\n' "$PW" "$PW" "$PW"; } |
			gnokey import -armor-path "$ARMOR" -name "$KEYNAME_DEFAULT" -home "$KEYHOME_DIR" -insecure-password-stdin \
				>/dev/null 2>>"$KEYHOME_DIR/.import.err" ||
			{ rm -f "$ARMOR"; echo "import failed (see $KEYHOME_DIR/.import.err; it holds no key material)"; exit 1; }
		rm -f "$ARMOR"
	else
		# gnokey reads the mnemonic first, then the passphrase twice, one line each on stdin. The mnemonic
		# is re-emitted with exactly one newline: an extra blank line would be taken as an EMPTY passphrase
		# and the key would be stored unencrypted.
		{ printf '%s\n' "$(cat "$MNEMONIC_FILE")"; printf '%s\n%s\n' "$PW" "$PW"; } |
			gnokey add -recover -insecure-password-stdin -home "$KEYHOME_DIR" "$KEYNAME_DEFAULT" >/dev/null 2>"$KEYHOME_DIR/.import.err" ||
			{ echo "import failed (details hidden: $KEYHOME_DIR/.import.err has no secrets but may help)"; exit 1; }
	fi
	rm -f "$KEYHOME_DIR/.import.err"
	echo "imported key '$KEYNAME_DEFAULT': $(address)"
}

cmd="${1:-}"; [ $# -gt 0 ] && shift || true
case "$cmd" in
import) do_import ;;
address) address ;;
run)
	read_password
	[ -n "$(address)" ] || { echo "run 'import' first" >&2; exit 2; }
	export KEYNAME="$KEYNAME_DEFAULT" KEYHOME="$KEYHOME_DIR" GNOKEY_INSECURE_STDIN=1
	export NS="${NS:-$(address)}"
	script="$1"; shift
	pw_stream | sh "$script" "$@"
	;;
*) echo "usage: $0 import | address | run <script> [args]" >&2; exit 2 ;;
esac
