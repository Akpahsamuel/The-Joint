#!/bin/sh
# Usage: scripts/setns.sh <ns> <ver>
# Copies realm/ and rewrites package paths so the copy can be deployed under the
# owner's namespace. Writes two trees:
#   build/<ns>-<ver>/         rewritten copy of realm/ INCLUDING realm/tests/ and a
#                             gnowork.toml (for `gno test ./...`)
#   build/<ns>-<ver>-deploy/  same tree WITHOUT the whole tests/ directory, any stray
#                             *_test.gno and *_filetest.gno removed, no gnowork.toml,
#                             empty dirs pruned (contract code only; deploy each package
#                             from here with `gnokey maketx addpkg -pkgdir`)
# Path rewrites:
#   gno.land/p/tavern/            -> gno.land/p/<ns>/   (also covers the tests' imports
#                                    and the tests gnomod.toml module line)
#   gno.land/r/tavern/town        -> gno.land/r/<ns>/town<ver>
#   gno.land/r/tavern/villagers   -> gno.land/r/<ns>/villagers<ver>
#   gno.land/r/tavern/townexample -> gno.land/r/<ns>/townexample<ver>
#   gno.land/r/tavern/tests/      -> gno.land/r/<ns>/tests/   (realm test modules)
#   /r/tavern/townexample         -> /r/<ns>/townexample<ver> (gnoweb hrefs, before town)
#   /r/tavern/town                -> /r/<ns>/town<ver>        (gnoweb hrefs such as Render links)
# Package clauses: a realm's package name must equal its last path element, so in
# r/tavern/<name>/ the clause `package <name>` becomes `package <name><ver>`.
# Tests import realms with an explicit alias (town "gno.land/r/tavern/town") so
# they keep compiling after the rewrite.
# Names are lowercase [a-z0-9_] (Gno path elements are lowercase; ver ends up in the
# realm path element town<ver>). The build copy gets an empty gnowork.toml.
# Portable: POSIX sh, no sed -i (works with BSD sed on macOS and GNU sed).
set -eu

if [ "$#" -ne 2 ]; then
	echo "usage: $0 <ns> <ver>   e.g. $0 g1example v0" >&2
	exit 2
fi
ns=$1
ver=$2

case "$ns" in
'' | *[!a-z0-9_]*)
	echo "error: ns must match [a-z0-9_]+ (got '$ns')" >&2
	exit 2
	;;
esac
case "$ver" in
'' | *[!a-z0-9_]*)
	echo "error: ver must match [a-z0-9_]+ (got '$ver')" >&2
	exit 2
	;;
esac

root=$(cd "$(dirname "$0")/.." && pwd)
src="$root/realm"
dst="$root/build/$ns-$ver"
dep="$root/build/$ns-$ver-deploy"

if [ ! -d "$src" ]; then
	echo "error: $src not found" >&2
	exit 1
fi

rm -rf "$dst" "$dep"
mkdir -p "$dst"
cp -R "$src/." "$dst/"
# drop macOS metadata that cp -R may have copied
find "$dst" -name '.DS_Store' -type f -exec rm -f {} +
# workspace marker: lets `gno test ./...` resolve p/ imports inside the build copy
: >"$dst/gnowork.toml"

# townexample is listed before town so a prefix match cannot hit it first.
find "$dst" -type f \( -name '*.gno' -o -name 'gnomod.toml' \) | while IFS= read -r f; do
	tmp="$f.setns.tmp"
	sed \
		-e "s#gno\.land/p/tavern/#gno.land/p/$ns/#g" \
		-e "s#gno\.land/r/tavern/tests/#gno.land/r/$ns/tests/#g" \
		-e "s#gno\.land/r/tavern/townexample#gno.land/r/$ns/townexample$ver#g" \
		-e "s#/r/tavern/townexample#/r/$ns/townexample$ver#g" \
		-e "s#gno\.land/r/tavern/villagers#gno.land/r/$ns/villagers$ver#g" \
		-e "s#gno\.land/r/tavern/town#gno.land/r/$ns/town$ver#g" \
		-e "s#/r/tavern/town#/r/$ns/town$ver#g" \
		"$f" >"$tmp"
	cat "$tmp" >"$f"
	rm -f "$tmp"
done

# realm package clauses: package <name> -> package <name><ver> (path element rule)
for name in town villagers townexample; do
	d="$dst/r/tavern/$name"
	[ -d "$d" ] || continue
	find "$d" -maxdepth 1 -type f -name '*.gno' | while IFS= read -r f; do
		tmp="$f.setns.tmp"
		sed \
			-e "s#^package $name\$#package $name$ver#" \
			-e "s#^package ${name}_test\$#package $name${ver}_test#" \
			"$f" >"$tmp"
		cat "$tmp" >"$f"
		rm -f "$tmp"
	done
done

# After path rewrite, a bare import of town/villagers resolves to package name
# town<ver> / villagers<ver>, so identifiers like town.GoodAle break. Force the
# historical aliases used by realm code and tests. Matches both:
#   import "gno.land/r/<ns>/town<ver>"
#   and a quoted path inside an import ( ... ) block.
# Skip lines that already have an alias (word before the quote).
find "$dst" -type f \( -name '*.gno' -o -name 'gnomod.toml' \) | while IFS= read -r f; do
	tmp="$f.setns.tmp"
	sed -E \
		-e "s#^([[:space:]]*)import \"gno\.land/r/$ns/town$ver\"#\1import town \"gno.land/r/$ns/town$ver\"#g" \
		-e "s#^([[:space:]]*)\"gno\.land/r/$ns/town$ver\"#\1town \"gno.land/r/$ns/town$ver\"#g" \
		-e "s#^([[:space:]]*)import \"gno\.land/r/$ns/villagers$ver\"#\1import villagers \"gno.land/r/$ns/villagers$ver\"#g" \
		-e "s#^([[:space:]]*)\"gno\.land/r/$ns/villagers$ver\"#\1villagers \"gno.land/r/$ns/villagers$ver\"#g" \
		-e "s#^([[:space:]]*)import \"gno\.land/r/$ns/townexample$ver\"#\1import townexample \"gno.land/r/$ns/townexample$ver\"#g" \
		-e "s#^([[:space:]]*)\"gno\.land/r/$ns/townexample$ver\"#\1townexample \"gno.land/r/$ns/townexample$ver\"#g" \
		"$f" >"$tmp"
	cat "$tmp" >"$f"
	rm -f "$tmp"
done

# deploy copy: same rewritten tree, contract code only (no tests/, no workspace marker)
mkdir -p "$dep"
cp -R "$dst/." "$dep/"
rm -rf "$dep/tests"
find "$dep" -type f \( -name '*_test.gno' -o -name '*_filetest.gno' \) -exec rm -f {} +
rm -f "$dep/gnowork.toml"
# prune directories left empty (repeat-safe: -depth visits children first)
find "$dep" -mindepth 1 -depth -type d -empty -exec rmdir {} +

echo "wrote $dst (with tests, for gno test)"
echo "wrote $dep (no tests, for deploy)"
