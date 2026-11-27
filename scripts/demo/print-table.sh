#!/bin/sh
# Print RESULTS_FILE as a markdown table (reuse smoke helper).
set -eu
exec sh "$(dirname "$0")/../smoke/print-table.sh"
