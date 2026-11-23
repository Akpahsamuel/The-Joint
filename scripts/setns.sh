#!/bin/sh
# Usage: scripts/setns.sh <ns> <ver>
# Copies realm/ to build/<ns>-<ver>/ and rewrites package paths so the copy can
# be deployed under the owner's namespace:
#   gno.land/p/tavern/            -> gno.land/p/<ns>/
#   gno.land/r/tavern/town        -> gno.land/r/<ns>/town<ver>
#   gno.land/r/tavern/villagers   -> gno.land/r/<ns>/villagers<ver>
#   gno.land/r/tavern/townexample -> gno.land/r/<ns>/townexample<ver>
# Portable: POSIX sh, no sed -i (works with BSD sed on macOS and GNU sed).
set -eu

if [ "$#" -ne 2 ]; then
	echo "usage: $0 <ns> <ver>   e.g. $0 g1example v0" >&2
	exit 2
fi
ns=$1
ver=$2

case "$ns" in
'' | *[!A-Za-z0-9_]*)
	echo "error: ns must match [A-Za-z0-9_]+ (got '$ns')" >&2
	exit 2
	;;
esac
case "$ver" in
'' | *[!A-Za-z0-9_]*)
	echo "error: ver must match [A-Za-z0-9_]+ (got '$ver')" >&2
	exit 2
	;;
esac

root=$(cd "$(dirname "$0")/.." && pwd)
src="$root/realm"
dst="$root/build/$ns-$ver"

if [ ! -d "$src" ]; then
	echo "error: $src not found" >&2
	exit 1
fi

rm -rf "$dst"
mkdir -p "$dst"
cp -R "$src/." "$dst/"

# townexample is listed before town so a prefix match cannot hit it first.
find "$dst" -type f \( -name '*.gno' -o -name 'gnomod.toml' \) | while IFS= read -r f; do
	tmp="$f.setns.tmp"
	sed \
		-e "s#gno\.land/p/tavern/#gno.land/p/$ns/#g" \
		-e "s#gno\.land/r/tavern/townexample#gno.land/r/$ns/townexample$ver#g" \
		-e "s#gno\.land/r/tavern/villagers#gno.land/r/$ns/villagers$ver#g" \
		-e "s#gno\.land/r/tavern/town#gno.land/r/$ns/town$ver#g" \
		"$f" >"$tmp"
	cat "$tmp" >"$f"
	rm -f "$tmp"
done

echo "wrote $dst"
