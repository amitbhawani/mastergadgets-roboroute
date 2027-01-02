#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
out="${1:-$root/dist/RoboRoute-Mac-v2.1-Pilot1.1.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name=RoboRoute-Mac-v2.1-Pilot1.1
dir="$work/$name"
mkdir -p "$dir/scripts" "$dir/node_modules"
cp -pr public "$dir/public"
cp -p ./*.mjs package.json package-lock.json Start-Live-Robot.command Start-Simulator.command START-HERE.txt README.md LICENSE HARDWARE-AND-ACCEPTANCE.md THIRD-PARTY-NOTICES.md "$dir/"
cp -p scripts/audit-sensor-trace.mjs "$dir/scripts/"
cp -pr node_modules/ws "$dir/node_modules/ws"
test -s "$dir/node_modules/ws/LICENSE"
chmod +x "$dir/"*.command
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
