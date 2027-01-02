#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-$PWD/dist/RoboRoute-Free-Scan.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
bash scripts/package-standalone.sh "$work/base.zip"
unzip -q "$work/base.zip" -d "$work"
name=RoboRoute-Free-Scan
dir="$work/$name"
mv "$work/RoboRoute-Mac-v2.1-Pilot1.4-Full" "$dir"
rm "$dir/Import-Existing-Map.command"
cp docs/free-scan.md "$dir/START-HERE.txt"
cp scripts/recover-survey.mjs "$dir/scripts/"
sed -e 's/--trace-sensors/--trace-sensors --free-scan/' -e 's/1.4 — standalone/1.4 — Free Scan/' scripts/Start-Standalone.command > "$dir/Start-Live-Robot.command"
sed 's/MAP PILOT 1.4 · VALIDATION/MAP PILOT 1.4 · FREE SCAN/g' public/index.html > "$dir/public/index.html"
chmod +x "$dir/"*.command
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
