#!/bin/sh
# Smoke: one failing call — expect realm panic text (state unchanged).
# Default: SetPrice(1) -> "town: price must be 200 to 1200"
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

echo "Expect a realm abort containing: town: price must be 200 to 1200"
set +e
run_call "SetPrice-fail" "$GAS_SMOKE" -func SetPrice -args 1
rc=$?
set -e
if [ "$rc" -eq 0 ]; then
	echo "UNEXPECTED: failing call returned success" >&2
	exit 1
fi
echo "failing call exited non-zero as expected (rc=$rc)"
exit 0
