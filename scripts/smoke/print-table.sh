#!/bin/sh
# Print the RESULTS_FILE as a markdown table.
set -eu
: "${RESULTS_FILE:?set RESULTS_FILE to the TSV from smoke steps}"

echo ""
echo "| step | gas used | storage delta | note |"
echo "| --- | --- | --- | --- |"
if [ -f "$RESULTS_FILE" ]; then
	while IFS="$(printf '\t')" read -r step gas delta note; do
		printf '| %s | %s | %s | %s |\n' "$step" "$gas" "$delta" "$note"
	done <"$RESULTS_FILE"
else
	echo "| (no results) | | | |"
fi
