#!/bin/sh
# Admin: StartSeason(durationSeconds). Default 7 days for a live pot during the video.
set -eu
. "$(dirname "$0")/common.sh"
export PATH="${HOME}/.gno/bin:${PATH:-}"

DUR="${DEMO_SEASON_SECONDS:-604800}"
echo "ACTION: StartSeason($DUR)  # admin only; opens live boards and pot"
run_call "StartSeason" "$GAS_SMOKE" -func StartSeason -args "$DUR"
demo_qeval "GetSeason" "GetSeason()"
