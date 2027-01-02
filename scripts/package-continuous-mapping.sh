#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
out="${1:-$root/dist/RoboRoute-Mac-Continuous-Mapping-v2.1-Pilot1.2.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name=RoboRoute-Mac-Continuous-Mapping-v2.1-Pilot1.2
dir="$work/$name"
mkdir -p "$dir/payload/public"
cp -p scripts/Update-Continuous-Mapping.command "$dir/Update-and-Start.command"
cp -p engine.mjs server.mjs location-finder.mjs package.json package-lock.json Start-Live-Robot.command README.md CHANGELOG.md "$dir/payload/"
cp -p public/app.js public/index.html public/style.css "$dir/payload/public/"
printf '%s\n' 'MAC ONLY — keep existing OnePlus APK. Stop robot; close old Terminal with Ctrl+C; run Update-and-Start.command. Choose the existing Pilot 1.1 folder if prompted. Map data and pairing stay intact. Confirm physical original Home position only if exact. Drive & map adds real observations; Continue scan requires fresh clearance. Supervised and unloaded.' > "$dir/START-HERE.txt"
chmod +x "$dir/Update-and-Start.command"
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
