#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
out="${1:-$root/dist/RoboRoute-Mac-Update-v2.0-RC22.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name=RoboRoute-Mac-Update-v2.0-RC22
dir="$work/$name"
mkdir -p "$dir/payload"
cp -p scripts/Update-and-Start.command "$dir/"
for f in odometry.mjs public/home-marker.png public/marker.html public/marker.css test/persistent.test.mjs engine.mjs server.mjs route-store.mjs simulator.mjs public/app.js public/index.html public/style.css package.json package-lock.json test/engine.test.mjs test/integration.test.mjs test/keyboard-input.test.mjs test/lease-integration.test.mjs test/storage.test.mjs README.md CHANGELOG.md docs/SETUP.md docs/UPSTREAM-CONTROL-AUDIT.md HARDWARE-AND-ACCEPTANCE.md TEST-RESULTS.txt; do
  mkdir -p "$dir/payload/$(dirname "$f")"
  cp "$f" "$dir/payload/$f"
done
cat > "$dir/START-HERE.txt" <<'TXT'
1. Save the current route before updating; any unsaved draft in RC21 is held in memory and will be lost on restart. STOP on the dashboard. Keep the wheels safely raised and a person beside the physical power switch.
2. In your old RoboRoute Terminal, press Control+C.
3. Double-click Update-and-Start.command. If asked, select your existing RoboRoute folder.
4. Open http://localhost:8081 and enter the new three-digit access code.
5. Keep the existing RC20 Android APK and its saved pairing. No Android update is necessary. Print the home marker from the Mac dashboard (18 cm square at actual size). Fix it to the wall and teach routes once in the marker coordinate frame. Older temporary-session routes are preserved but must be re-taught once. Open RoboRoute; it will reconnect to the saved Mac pairing URL and prepare USB automatically. If the URL was lost on reinstall, enter it once from Terminal.
6. Wait for Robot connected and Ready on Mac. Click Start driving and verify the clear area/physical stop once. No phone tap needed for ordinary reconnects. A local phone STOP or bumper requires inspection and local reset. Keep the Huawei app open. At a new AR session, show the fixed home marker and click Confirm fixed home marker on Mac (no separate Take control needed); saved home routes reappear. Fresh depth / observed clearance is required before replay. Select the route direction and click Record while direct RC is enabled, with live tracking and sonar. Save at the destination. A normal sonar hold preserves the active recording. A sensor fault stops motion and holds the route draft; after inspecting, Start driving resumes capture at the last verified stationary pose, not motor movement. A paused valid route can be saved at its last verified endpoint. No three-minute recording timeout; the route point limit remains. Explicit emergency STOP still requires deliberate resume. Record the same direction again for V2; record the opposite direction to complete the selected version. Explore with manual drive or plan an observed-floor path with Plan route on map, then save.
Hold forward/reverse plus left/right or a diagonal on-screen arrow to drive a curve. Release all directions to stop. The Mac cuts forward motor requests at the chosen front clearance (60 cm preselected; 45/60/75 cm require verified braking, 100/125 cm available), including curves; it does not resume forward until a fresh input. RC15 Android retains its 45 cm independent fallback. Actual stopping distance must be verified. Direct RC ramps to 80% maximum motor command, not a measured speed limit. It retains front sonar, bumpers, battery and deadman stops; camera tracking is informational for ordinary manual drive and mandatory during route recording. Recording does not require near/far sonar commissioning. Prepare a selected version, then practice or deliver from its recorded start. The old near/far placement sequence is no longer mandatory; live sonar samples and confirmation of actual measured response are used for initial commissioning. Protected real depth, braking and emergency checks remain. Practice logs tracked arrival or stop; no automatic motion tuning. Confirm checks only after physically performing them. Use the short first-time floor brake pulse only on a clear floor with a power cutoff operator.
RC7 Android can pause phone video encoding without pausing navigation tracking. Older APKs only hide Mac preview.
TXT
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
