#!/bin/bash
set -euo pipefail
echo "Research branch: installer packaging disabled until hardware qualification." >&2; exit 1
cd "$(dirname "$0")/.."
root="$PWD"
out="${1:-$root/dist/RoboRoute-Mac-Update-v2.0-RC26.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name=RoboRoute-Mac-Update-v2.0-RC26
dir="$work/$name"
mkdir -p "$dir/payload"
cp -p scripts/Update-and-Start.command scripts/backup-live-draft.mjs "$dir/"
for f in explore.mjs navigation.mjs test/explore.test.mjs odometry.mjs public/home-marker.png public/marker.html public/marker.css test/persistent.test.mjs engine.mjs server.mjs route-store.mjs simulator.mjs public/app.js public/index.html public/style.css package.json package-lock.json test/engine.test.mjs test/integration.test.mjs test/keyboard-input.test.mjs test/lease-integration.test.mjs test/storage.test.mjs README.md CHANGELOG.md docs/SETUP.md docs/UPSTREAM-CONTROL-AUDIT.md HARDWARE-AND-ACCEPTANCE.md TEST-RESULTS.txt; do
  mkdir -p "$dir/payload/$(dirname "$f")"
  cp "$f" "$dir/payload/$f"
done
cat > "$dir/START-HERE.txt" <<'TXT'
1. STOP and disarm on the Mac dashboard; keep the old Terminal running. Keep the physical power switch within reach.
2. Double-click Update-and-Start.command. Select the original RoboRoute folder if asked. Enter the OLD Terminal's three-digit code; the updater reads and backs up the existing draft locally before any restart.
3. Only AFTER "draft backed up" or "no unsaved route" appears, press Control+C in the OLD Terminal, then Enter in the updater. Open http://localhost:8081 and enter the NEW three-digit code.
4. On OnePlus 13R install the RC26 APK from our GitHub release (if Android refuses replacing an older debug signature, uninstall only that older APK; Mac route backups remain). Allow USB and camera, enter the Mac Terminal pairing URL. Measure actual camera-lens height above the floor. Keep the lens as close as possible to the previous phone's position relative to chassis; same forward direction.
5. Keep the original 18 cm Home marker fixed. Show it to the camera and confirm on the Mac. V1/V2 remain; use the labeled start and heading guide rather than assuming the marker is the route start. Avoid lifting a robot during active tracking.
6. Explore & Map requires fresh measured depth, sonar >=100 cm, verified physical braking and wheel/pose data. Place the unloaded robot in a clear level enclosed area, stay beside the physical switch, no stairs, people or pets. Confirm checks only after performing them. The scan is deliberately bounded to 60 s, 4 m travel, 2 m from start and 12 steps, on freshly verified floor only; stops on missing sensors, obstacle, speed or no verified next path. It saves the observed map but does not guarantee whole-home coverage or unattended operation.
7. Select a saved route, align to its recorded start and heading, prepare and practice. Full autonomous replay requires a fresh depth map; the existing short straight test has separate criteria. No guessed paths or automatic motion on reconnect.
Direct RC retains the earlier 80% maximum motor command and combined keyboard/diagonal steering, front-sonar cutoff, emergency stop and independent phone watchdog. 45/60/75 cm settings require physically verified braking. Camera preview may be hidden while tracking remains active.
TXT
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
