#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
out="${1:-$root/dist/RoboRoute-Mac-Update-v2.0-RC4.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name=RoboRoute-Mac-Update-v2.0-RC4
dir="$work/$name"
mkdir -p "$dir/payload"
cp -p scripts/Update-and-Start.command "$dir/"
for f in engine.mjs server.mjs public/app.js public/index.html public/style.css package.json package-lock.json test/engine.test.mjs test/lease-integration.test.mjs README.md CHANGELOG.md docs/SETUP.md TEST-RESULTS.txt; do
  mkdir -p "$dir/payload/$(dirname "$f")"
  cp "$f" "$dir/payload/$f"
done
cat > "$dir/START-HERE.txt" <<'TXT'
1. STOP on the dashboard. Keep the wheels safely raised and a person beside the physical power switch.
2. In your old RoboRoute Terminal, press Control+C.
3. Double-click Update-and-Start.command. If asked, select your existing RoboRoute folder.
4. Open http://localhost:8081 and enter the new three-digit access code.
5. On Huawei, reconnect using the saved pairing URL; no APK reinstall.
6. Wait for USB connected, then select Take control if not already active, Clear stop if latched.
Do not enable floor drive until hardware checks pass.
Hide preview stops Mac image fetching only. Phone tracking and streaming remain active.
TXT
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
