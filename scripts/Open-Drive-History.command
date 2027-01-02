#!/bin/bash
set -eu
dir="${MG_DATA_DIR:-$HOME/Library/Application Support/Master Gadgets/RoboRoute}/drive-history"
if [ -d "$dir" ]; then open "$dir"; else echo "Launch Master Map once to create your drive history."; fi
