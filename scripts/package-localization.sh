#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
out="${1:-$root/dist/RoboRoute-Mac-v2.1-Pilot1.3-Update.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name=RoboRoute-Mac-v2.1-Pilot1.3-Update
dir="$work/$name"
payload="$dir/payload"
mkdir -p "$payload/public" "$payload/node_modules" "$payload/scripts" "$payload/docs"
cp -p scripts/Update-Localization.command "$dir/Update-and-Start.command"
cp -p ./*.mjs package.json package-lock.json Start-Live-Robot.command Start-Simulator.command README.md CHANGELOG.md LICENSE THIRD-PARTY-NOTICES.md HARDWARE-AND-ACCEPTANCE.md "$payload/"
cp -pr public/. "$payload/public/"
cp -pr node_modules/ws "$payload/node_modules/"
cp -p scripts/audit-sensor-trace.mjs "$payload/scripts/"
cp -p docs/localization-validation.md "$payload/docs/"
cp -p START-HERE.txt "$dir/START-HERE.txt"
chmod +x "$dir/Update-and-Start.command" "$payload/"*.command
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
