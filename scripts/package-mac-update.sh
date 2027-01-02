#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
out="${1:-$root/dist/RoboRoute-Mac-Update-v2.0-RC24.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name=RoboRoute-Mac-Update-v2.0-RC24
dir="$work/$name"
mkdir -p "$dir/payload"
cp -p scripts/Update-and-Start.command scripts/backup-live-draft.mjs "$dir/"
for f in odometry.mjs public/home-marker.png public/marker.html public/marker.css test/persistent.test.mjs engine.mjs server.mjs route-store.mjs simulator.mjs public/app.js public/index.html public/style.css package.json package-lock.json test/engine.test.mjs test/integration.test.mjs test/keyboard-input.test.mjs test/lease-integration.test.mjs test/storage.test.mjs README.md CHANGELOG.md docs/SETUP.md docs/UPSTREAM-CONTROL-AUDIT.md HARDWARE-AND-ACCEPTANCE.md TEST-RESULTS.txt; do
  mkdir -p "$dir/payload/$(dirname "$f")"
  cp "$f" "$dir/payload/$f"
done
cat > "$dir/START-HERE.txt" <<'TXT'
1. STOP and disarm on the Mac dashboard; keep the old Terminal running. Keep the physical power switch within reach.
2. Double-click Update-and-Start.command. Select the original RoboRoute folder if asked. Enter the OLD Terminal's three-digit code; the updater reads and backs up the existing draft locally before any restart.
3. Only AFTER "draft backed up" or "no unsaved route" appears, press Control+C in the OLD Terminal, then Enter in the updater. Open http://localhost:8081 and enter the NEW three-digit code.
4. Install RC24 Android APK (keep the original saved pairing if available; enter Terminal URL again if Android requires uninstall). Measure physical camera lens height and enter the real value. Keep the original 18 cm marker fixed. Show it to the camera and confirm it on the Mac.
5. Confirm Home marker when visual tracking is active. Save the verified section if at least three points spanning 60 cm exist; otherwise resume at the last tracked point and finish teaching. Stop and disarm at the original route start.
6. Test V1 straight route can replay a verified 0.6–2 m straight route without depth ONLY with adult physically supervising a clear level corridor and 1 m clearance beyond destination, measured braking, and working stop/sonar/encoders/USB. This is stop-only, no turns or detours. Full delivery still needs live depth. Keep emergency stop available; verify real arrival.
Hold forward/reverse plus left/right or a diagonal on-screen arrow to drive a curve. Release all directions to stop. The Mac cuts forward motor requests at the chosen front clearance (60 cm preselected; 45/60/75 cm require verified braking, 100/125 cm available), including curves; it does not resume forward until a fresh input. RC24 Android retains its 45 cm independent fallback. Actual stopping distance must be verified. Direct RC ramps to 80% maximum motor command, not a measured speed limit. It retains front sonar, bumpers, battery and deadman stops; camera tracking is informational for ordinary manual drive and mandatory during route recording. Recording does not require near/far sonar commissioning. Prepare a selected version, then practice or deliver from its recorded start. The old near/far placement sequence is no longer mandatory; live sonar samples and confirmation of actual measured response are used for initial commissioning. Protected real depth, braking and emergency checks remain. Practice logs tracked arrival or stop; no automatic motion tuning. Confirm checks only after physically performing them. Use the short first-time floor brake pulse only on a clear floor with a power cutoff operator.
RC7 Android can pause phone video encoding without pausing navigation tracking. Older APKs only hide Mac preview.
TXT
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
