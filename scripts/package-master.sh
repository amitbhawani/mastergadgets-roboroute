#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-$PWD/dist/RoboRoute-Master-Map-1.6.2-Mac.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
bash scripts/package-standalone.sh "$work/base.zip"
unzip -q "$work/base.zip" -d "$work"
name=RoboRoute-Master-Map-1.6.2
dir="$work/$name"
mv "$work/RoboRoute-Mac-v2.1-Pilot1.4-Full" "$dir"
rm "$dir/Import-Existing-Map.command"
cp docs/master-map.md "$dir/START-HERE.txt"
sed -e 's/--trace-sensors/--trace-sensors --room-mapper/' -e 's/Map Pilot 1.4/Master Map 1.6.2/' scripts/Start-Standalone.command > "$dir/Start-Live-Robot.command"
sed 's/MAP PILOT 1.4 · VALIDATION/MASTER MAP 1.6.2/g' public/index.html > "$dir/public/index.html"
cp "scripts/Open-Drive-History.command" "$dir/Open Drive History.command"
chmod +x "$dir/"*.command
if find "$dir" -name '*.survey*' -o -name '*.jsonl' -o -name '*.atlas*' -o -name phone-key.txt | grep . ; then exit 1; fi
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
