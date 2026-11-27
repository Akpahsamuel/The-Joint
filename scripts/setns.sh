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
#   gno.land/p/joint/            -> gno.land/p/<ns>/
#   gno.land/r/joint/town        -> gno.land/r/<ns>/joint<ver>     (deployed name)
#   gno.land/r/joint/villagers   -> gno.land/r/<ns>/villagers<ver>
#   gno.land/r/joint/townexample -> gno.land/r/<ns>/jointexample<ver>
#   gno.land/r/joint/tests/      -> gno.land/r/<ns>/tests/
#   /r/joint/townexample         -> /r/<ns>/jointexample<ver> (gnoweb hrefs, before town)
#   /r/joint/town                -> /r/<ns>/joint<ver>
# Package clauses (path-element rule): town -> joint<ver>, townexample -> jointexample<ver>,
# villagers -> villagers<ver>. Source dirs under realm/ keep the historical names town /
# townexample / villagers; the build tree renames town -> joint<ver> and
# townexample -> jointexample<ver> so pkgdir matches the last path element.
# Tests keep importing with alias town / villagers / townexample so identifiers
# like town.GoodAle still compile after the rewrite.
# Names are lowercase [a-z0-9_]. Portable: POSIX sh, no sed -i.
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
find "$dst" -name '.DS_Store' -type f -exec rm -f {} +
: >"$dst/gnowork.toml"

# townexample before town so a prefix match cannot hit it first.
# Deployed realm names: joint<ver>, jointexample<ver> (not town<ver>).
find "$dst" -type f \( -name '*.gno' -o -name 'gnomod.toml' \) | while IFS= read -r f; do
	tmp="$f.setns.tmp"
	sed \
		-e "s#gno\.land/p/joint/#gno.land/p/$ns/#g" \
		-e "s#gno\.land/r/joint/tests/#gno.land/r/$ns/tests/#g" \
		-e "s#gno\.land/r/joint/townexample#gno.land/r/$ns/jointexample$ver#g" \
		-e "s#/r/joint/townexample#/r/$ns/jointexample$ver#g" \
		-e "s#gno\.land/r/joint/villagers#gno.land/r/$ns/villagers$ver#g" \
		-e "s#gno\.land/r/joint/town#gno.land/r/$ns/joint$ver#g" \
		-e "s#/r/joint/town#/r/$ns/joint$ver#g" \
		"$f" >"$tmp"
	cat "$tmp" >"$f"
	rm -f "$tmp"
done

# Package clauses before directory rename (files still under r/joint/town etc.).
# town -> joint<ver>, townexample -> jointexample<ver>, villagers -> villagers<ver>.
rewrite_pkg_clause() {
	src_name=$1
	dst_name=$2
	d="$dst/r/joint/$src_name"
	[ -d "$d" ] || return 0
	find "$d" -maxdepth 1 -type f -name '*.gno' | while IFS= read -r f; do
		tmp="$f.setns.tmp"
		sed \
			-e "s#^package $src_name\$#package $dst_name#" \
			-e "s#^package ${src_name}_test\$#package ${dst_name}_test#" \
			"$f" >"$tmp"
		cat "$tmp" >"$f"
		rm -f "$tmp"
	done
}
rewrite_pkg_clause town "joint$ver"
rewrite_pkg_clause townexample "jointexample$ver"
rewrite_pkg_clause villagers "villagers$ver"

# Rename dirs so last path element matches the package clause / -pkgpath.
if [ -d "$dst/r/joint/townexample" ]; then
	mv "$dst/r/joint/townexample" "$dst/r/joint/jointexample$ver"
fi
if [ -d "$dst/r/joint/town" ]; then
	mv "$dst/r/joint/town" "$dst/r/joint/joint$ver"
fi
if [ -d "$dst/r/joint/villagers" ]; then
	mv "$dst/r/joint/villagers" "$dst/r/joint/villagers$ver"
fi

# Force historical import aliases so town.X / villagers.X / townexample.X still work.
find "$dst" -type f \( -name '*.gno' -o -name 'gnomod.toml' \) | while IFS= read -r f; do
	tmp="$f.setns.tmp"
	sed -E \
		-e "s#^([[:space:]]*)import \"gno\.land/r/$ns/joint$ver\"#\1import town \"gno.land/r/$ns/joint$ver\"#g" \
		-e "s#^([[:space:]]*)\"gno\.land/r/$ns/joint$ver\"#\1town \"gno.land/r/$ns/joint$ver\"#g" \
		-e "s#^([[:space:]]*)import \"gno\.land/r/$ns/villagers$ver\"#\1import villagers \"gno.land/r/$ns/villagers$ver\"#g" \
		-e "s#^([[:space:]]*)\"gno\.land/r/$ns/villagers$ver\"#\1villagers \"gno.land/r/$ns/villagers$ver\"#g" \
		-e "s#^([[:space:]]*)import \"gno\.land/r/$ns/jointexample$ver\"#\1import townexample \"gno.land/r/$ns/jointexample$ver\"#g" \
		-e "s#^([[:space:]]*)\"gno\.land/r/$ns/jointexample$ver\"#\1townexample \"gno.land/r/$ns/jointexample$ver\"#g" \
		"$f" >"$tmp"
	cat "$tmp" >"$f"
	rm -f "$tmp"
done

# Also rewrite existing aliases that still say the old path suffix after content rewrite:
#   import town "gno.land/r/<ns>/jointv1"  (already correct)
#   import town "gno.land/r/joint/town" was rewritten to jointv1 path — good.
# Tests that used: town "gno.land/r/joint/town" become town "gno.land/r/<ns>/jointv1".

mkdir -p "$dep"
cp -R "$dst/." "$dep/"
rm -rf "$dep/tests"
find "$dep" -type f \( -name '*_test.gno' -o -name '*_filetest.gno' \) -exec rm -f {} +
rm -f "$dep/gnowork.toml"
find "$dep" -mindepth 1 -depth -type d -empty -exec rmdir {} +

echo "wrote $dst (with tests, for gno test)"
echo "wrote $dep (no tests, for deploy)"
echo "deployed realm paths: gno.land/r/$ns/joint$ver  gno.land/r/$ns/villagers$ver  gno.land/r/$ns/jointexample$ver"
