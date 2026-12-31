#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
out="${1:-$root/dist/RoboRoute-Mac-Update-v2.0-RC13.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name=RoboRoute-Mac-Update-v2.0-RC13
dir="$work/$name"
mkdir -p "$dir/payload"
cp -p scripts/Update-and-Start.command "$dir/"
for f in engine.mjs server.mjs simulator.mjs public/app.js public/index.html public/style.css package.json package-lock.json test/engine.test.mjs test/integration.test.mjs test/keyboard-input.test.mjs test/lease-integration.test.mjs README.md CHANGELOG.md docs/SETUP.md docs/UPSTREAM-CONTROL-AUDIT.md HARDWARE-AND-ACCEPTANCE.md TEST-RESULTS.txt; do
  mkdir -p "$dir/payload/$(dirname "$f")"
  cp "$f" "$dir/payload/$f"
done
cat > "$dir/START-HERE.txt" <<'TXT'
1. STOP on the dashboard. Keep the wheels safely raised and a person beside the physical power switch.
2. In your old RoboRoute Terminal, press Control+C.
3. Double-click Update-and-Start.command. If asked, select your existing RoboRoute folder.
4. Open http://localhost:8081 and enter the new three-digit access code.
5. Install the matched RC13 Android APK; both components now use separate direct RC and protected route modes. Reconnect / prepare robot using the existing private pairing URL from Mac Terminal.
6. Wait for USB connected and tap Enable control (RC2) or Connect / prepare robot (RC5/RC7/RC9) on Huawei. Click Drive RC manually for supervised manual driving. Protected driving and autonomous route teaching require verified sonar.
Hold keyboard arrow keys or the on-screen arrows. Release to stop. Direct RC ramps to 80% maximum motor command, not a measured speed limit. It retains front sonar, bumpers, battery and deadman stops; camera tracking is informational. Protected route mode retains tracking and speed limits. Confirm checks only after physically performing them. Use the short first-time floor brake pulse only on a clear floor with a power cutoff operator.
RC7 Android can pause phone video encoding without pausing navigation tracking. Older APKs only hide Mac preview.
TXT
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
