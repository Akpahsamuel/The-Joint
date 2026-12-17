#!/bin/sh
# MAINNET deploy wrapper (owner decision): signs with a raw private key pasted into .env.mainnet.
# Never prints the key or the password. The agent never reads .env.mainnet.
#
# Uses .env.mainnet and .keybase-mainnet if present; otherwise the password in server/.env and the key
# already imported in .keybase-testnet (no paste needed).
# Usage (from the repo root):
#   sh scripts/deploy/mainnet-key.sh init       # writes an empty .env.mainnet (git-ignored, mode 600)
#   ... paste MAINNET_PRIVATE_KEY (64 hex chars) and DEPLOY_KEYBASE_PASSWORD (8+ chars) into it ...
#   sh scripts/deploy/mainnet-key.sh import     # imports the key, refuses any address but the owner's
#   sh scripts/deploy/mainnet-key.sh deploy     # per package: dry run, then broadcast; stops on any error
#   sh scripts/deploy/mainnet-key.sh settown    # after gpas.gno.land enables villagersv1 and jointv1
#   sh scripts/deploy/mainnet-key.sh townmath   # redeploy townmath at the same path after a refusal
#   sh scripts/deploy/mainnet-key.sh example    # optional 4th package (adoption example), dry run first
#   sh scripts/deploy/mainnet-key.sh postcheck  # read-only checks
#   sh scripts/deploy/mainnet-key.sh wipe       # deletes the local keybase and .env.mainnet
#
# Overrides for rehearsal only: ENV_FILE, KEYHOME_DIR, EXPECTED_ADDR.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
# Default: a dedicated .env.mainnet and .keybase-mainnet. If you have not made them, reuse the testnet
# setup: the password in server/.env and the key already imported in .keybase-testnet.
if [ -f "$ROOT/.env.mainnet" ] || [ ! -f "$ROOT/server/.env" ]; then DEF_ENV="$ROOT/.env.mainnet"; else DEF_ENV="$ROOT/server/.env"; fi
if [ -d "$ROOT/.keybase-mainnet" ] || [ ! -d "$ROOT/.keybase-testnet" ]; then DEF_KB="$ROOT/.keybase-mainnet"; else DEF_KB="$ROOT/.keybase-testnet"; fi
ENV_FILE="${ENV_FILE:-$DEF_ENV}"
KEYHOME_DIR="${KEYHOME_DIR:-$DEF_KB}"
EXPECTED_ADDR="${EXPECTED_ADDR:-g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3}"
KEYNAME_DEFAULT="deployer"

export PATH="/opt/homebrew/bin:/usr/local/go/bin:$HOME/.gno/bin:$PATH"
export GNOROOT="${GNOROOT:-$HOME/.gno/src/gno}"

# Deposit caps per package (ugnot). A deposit above the cap makes the transaction fail instead of
# locking more than expected. Onyx measured: townmath ~5, villagers ~4, town ~22 GNOT.
CAP_TOWNMATH=10000000
CAP_VILLAGERS=10000000
CAP_TOWN=35000000
CAP_CALL=1000000

env_get() {
	[ -f "$ENV_FILE" ] || { echo "missing $ENV_FILE (run: sh scripts/deploy/mainnet-key.sh init)" >&2; exit 2; }
	sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 | tr -d '\r' | sed 's/^"//; s/"$//; s/^0x//; s/^ *//; s/ *$//'
}

read_secrets() {
	PW=$(env_get DEPLOY_KEYBASE_PASSWORD)
	if [ "${#PW}" -lt 8 ]; then
		echo "DEPLOY_KEYBASE_PASSWORD in $ENV_FILE must be 8+ characters." >&2
		exit 2
	fi
	# The key itself is only needed when the keybase does not hold the owner key yet.
	PK=""
	if [ "$(address)" != "$EXPECTED_ADDR" ]; then
		PK=$(env_get MAINNET_PRIVATE_KEY)
		if ! printf '%s' "$PK" | grep -qE '^[0-9a-fA-F]{64}$'; then
			echo "The keybase $KEYHOME_DIR has no key for $EXPECTED_ADDR, and MAINNET_PRIVATE_KEY in $ENV_FILE is not 64 hex characters." >&2
			exit 2
		fi
	fi
}

pw_stream() { while :; do printf '%s\n' "$PW"; done; }

address() {
	gnokey list -home "$KEYHOME_DIR" 2>/dev/null | sed -n "s/.*$KEYNAME_DEFAULT .*addr: \(g1[a-z0-9]*\).*/\1/p" | head -n 1
}

do_init() {
	if [ -e "$ENV_FILE" ]; then echo "$ENV_FILE already exists; not touching it."; return 0; fi
	( umask 077; printf 'MAINNET_PRIVATE_KEY=\nDEPLOY_KEYBASE_PASSWORD=\n' > "$ENV_FILE" )
	echo "created $ENV_FILE. Paste the key after MAINNET_PRIVATE_KEY= and pick a password after DEPLOY_KEYBASE_PASSWORD="
}

do_import() {
	mkdir -p "$KEYHOME_DIR"; chmod 700 "$KEYHOME_DIR"
	read_secrets
	if [ -n "$(address)" ]; then
		echo "key '$KEYNAME_DEFAULT' already imported: $(address)"
	else
		HEX="$KEYHOME_DIR/.k.hex"; ARMOR="$KEYHOME_DIR/.k.armor"
		trap 'rm -f "$HEX" "$ARMOR"' EXIT
		( umask 077; printf '%s' "$PK" > "$HEX" )
		ADDR=$( cd "$ROOT/server" && HEXKEY_PASSPHRASE="$PW" go run ./cmd/hexkeyarmor -in "$HEX" -out "$ARMOR" 2>"$KEYHOME_DIR/.err" ) ||
			{ echo "armor step failed (see $KEYHOME_DIR/.err, it holds no key material)" >&2; exit 1; }
		if [ "$ADDR" != "$EXPECTED_ADDR" ]; then
			rm -rf "$KEYHOME_DIR"
			echo "WRONG KEY: it gives address $ADDR but the owner address is $EXPECTED_ADDR. Nothing imported." >&2
			exit 1
		fi
		# armor passphrase, then the new keybase password twice
		printf '%s\n%s\n%s\n' "$PW" "$PW" "$PW" |
			gnokey import -armor-path "$ARMOR" -name "$KEYNAME_DEFAULT" -home "$KEYHOME_DIR" -insecure-password-stdin \
				>/dev/null 2>"$KEYHOME_DIR/.err" ||
			{ echo "import failed (see $KEYHOME_DIR/.err, it holds no key material)" >&2; exit 1; }
		rm -f "$HEX" "$ARMOR" "$KEYHOME_DIR/.err"
		trap - EXIT
		echo "imported key '$KEYNAME_DEFAULT': $(address)"
	fi
	[ "$(address)" = "$EXPECTED_ADDR" ] || { echo "keybase address does not match the owner address" >&2; exit 1; }
}

export_env() {
	export NS="$EXPECTED_ADDR" VER=v1 CHAINID=gnoland-1 REMOTE=https://rpc.gno.land:443
	export KEYNAME="$KEYNAME_DEFAULT" KEYHOME="$KEYHOME_DIR" GNOKEY_INSECURE_STDIN=1 SIGNER_ADDR="$EXPECTED_ADDR"
}

# step <label> <script> <deposit-cap-ugnot>: dry run first, broadcast only if it passed.
step() {
	label=$1; script=$2; cap=$3
	echo ""
	echo "################ $label: DRY RUN (nothing is sent) ################"
	if ! pw_stream | MODE=simulate MAX_DEPOSIT="${cap}ugnot" sh "$ROOT/scripts/deploy/$script"; then
		echo "" >&2
		echo "DRY RUN FAILED for $label. Nothing was broadcast for this step. Stop here and send the output above to the agent (it holds no secrets)." >&2
		exit 1
	fi
	echo "################ $label: BROADCAST ################"
	pw_stream | MODE=broadcast MAX_DEPOSIT="${cap}ugnot" sh "$ROOT/scripts/deploy/$script" ||
		{ echo "BROADCAST FAILED for $label. Check the sequence and balance before retrying." >&2; exit 1; }
	sleep 8
}

do_deploy() {
	do_import
	export_env
	echo ""
	echo "Mainnet chain $CHAINID, signer $EXPECTED_ADDR"
	gnokey query -remote "$REMOTE" "bank/balances/$EXPECTED_ADDR" | grep -E 'data' || true
	echo "Will deploy, each after a dry run: townmath, villagers, town, then villagers.SetTown."
	echo "Deposits are real GNOT and packages are immutable."
	printf 'Type DEPLOY to continue: '
	read -r ans </dev/tty
	[ "$ans" = "DEPLOY" ] || { echo "cancelled"; exit 1; }
	step "townmath"        01-deploy-townmath.sh   "$CAP_TOWNMATH"
	step "villagers"       02-deploy-villagers.sh  "$CAP_VILLAGERS"
	step "town"            03-deploy-town.sh       "$CAP_TOWN"
	step "villagers.SetTown" 05-set-town.sh        "$CAP_CALL"
	echo ""
	echo "Deploy finished. Running the read-only checks:"
	sh "$ROOT/scripts/deploy/06-postcheck.sh"
	echo ""
	echo "When satisfied, run: sh scripts/deploy/mainnet-key.sh wipe"
}

# Run after the review board has enabled villagersv1 and jointv1: only SetTown, then the read-only checks.
do_settown() {
	do_import
	export_env
	N=$EXPECTED_ADDR
	for p in "r/$N/villagersv1" "r/$N/jointv1"; do
		if gnokey query -remote "$REMOTE" vm/qfile -data "gno.land/$p" 2>&1 | grep -q 'is not available\|not found'; then
			echo "gno.land/$p is not enabled yet. Check https://gpas.gno.land and try again later. Nothing sent." >&2
			exit 1
		fi
	done
	step "villagers.SetTown" 05-set-town.sh "$CAP_CALL"
	sh "$ROOT/scripts/deploy/06-postcheck.sh"
}

# Redeploy townmath at the same path after the chain refused the first copy (dry run first).
do_townmath() {
	do_import
	export_env
	step "townmath" 01-deploy-townmath.sh "$CAP_TOWNMATH"
}

# Optional fourth package: the small adoption example (read-only supplier dashboard).
do_example() {
	do_import
	export_env
	step "townexample" 04-deploy-townexample.sh 5000000
}

do_postcheck() {
	export_env
	sh "$ROOT/scripts/deploy/06-postcheck.sh"
}

do_wipe() {
	# Only the mainnet-specific files. Never server/.env or the testnet keybase.
	case "$ENV_FILE" in */.env.mainnet) ;; *) echo "not wiping $ENV_FILE (only .env.mainnet is removed)" ;; esac
	case "$KEYHOME_DIR" in */.keybase-mainnet) ;; *) echo "not wiping $KEYHOME_DIR (only .keybase-mainnet is removed)" ;; esac
	case "$KEYHOME_DIR" in */.keybase-mainnet) rm -rf "$KEYHOME_DIR"; echo "removed $KEYHOME_DIR" ;; esac
	case "$ENV_FILE" in */.env.mainnet) [ -f "$ENV_FILE" ] && { rm -P "$ENV_FILE" 2>/dev/null || rm -f "$ENV_FILE"; echo "removed $ENV_FILE"; } ;; esac
	return 0
}

cmd="${1:-}"
case "$cmd" in
init) do_init ;;
import) do_import ;;
address) address ;;
deploy) do_deploy ;;
settown) do_settown ;;
example) do_example ;;
townmath) do_townmath ;;
postcheck) do_postcheck ;;
wipe) do_wipe ;;
*) echo "usage: $0 init | import | deploy | settown | townmath | example | postcheck | wipe" >&2; exit 2 ;;
esac
