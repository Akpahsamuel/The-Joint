#!/bin/sh
# Smoke: Render / api reads (queries only, no signing).
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

owner=$(resolve_signer)

echo "======== Render(\"\") ========"
gnokey_query vm/qrender -data "${TOWN_PATH}:" || true
echo ""
echo "======== Render(\"api/town\") ========"
gnokey_query vm/qrender -data "${TOWN_PATH}:api/town" || true
echo ""
echo "======== Render(\"api/tavern/<owner>\") ========"
gnokey_query vm/qrender -data "${TOWN_PATH}:api/tavern/${owner}" || true
echo ""
append_result "Render-api" "0" "0" "queries-only"
