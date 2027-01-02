#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
out="${1:-$root/dist/RoboRoute-Mac-v2.1-Pilot1.4-Full.zip}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name=RoboRoute-Mac-v2.1-Pilot1.4-Full
dir="$work/$name"
mkdir -p "$dir/public" "$dir/node_modules" "$dir/scripts" "$dir/docs"
cp -p ./*.mjs package.json package-lock.json Start-Simulator.command README.md CHANGELOG.md LICENSE THIRD-PARTY-NOTICES.md HARDWARE-AND-ACCEPTANCE.md "$dir/"
cp -pr public/. "$dir/public/"
cp -pr node_modules/ws "$dir/node_modules/"
cp -p scripts/audit-sensor-trace.mjs "$dir/scripts/"
cp -p docs/oneplus-room-validation.md docs/localization-validation.md "$dir/docs/"
cp -p scripts/Start-Standalone.command "$dir/Start-Live-Robot.command"
cp -p scripts/Import-Existing-Map.command "$dir/Import-Existing-Map.command"
cat > "$dir/START-HERE.txt" <<'DOC'
MASTER GADGETS ROBOROUTE — MAP PILOT 1.4 — FULL MAC BUILD
No prior installation needed. Node.js 20+ required (already installed on the existing test Mac).

1. Stop the robot. If an old RoboRoute Terminal is running, press Control+C in it.
2. Extract this ZIP. Double-click Start-Live-Robot.command. The private data folder is automatically created at ~/Library/Application Support/Master Gadgets/RoboRoute.
3. It will show the dashboard URL, a new 3-digit dashboard access code, and the private ws:// phone pairing URL. Close any other robot controller. On RoboRoute 13R, enter the displayed ws:// URL, connect the RTR-520 USB and allow permissions.
4. Open http://localhost:8081 in Chrome. Enter the 3-digit code from Terminal.
5. Enter the measured lens height on the OnePlus. Use Recheck floor (keep map) if changed. Create Home map at the stationary desired Home point, or restore the existing saved map if one is present. The separately stored maps and pairing data survive removing this downloaded application folder. Use Drive & map to show textured floor and distinctive landmarks, then Continue scan when fresh clearance permits. 3D includes estimated depth and cannot confirm wheel clearance.
6. First supervised autonomous return: map a short known-clear path, leave the robot unloaded and an adult next to the physical cutoff; click Return Home, confirming actual hardware/braking and clearance checks. No automatic motion after reconnect. Physical autonomous arrival remains unverified.

OPTIONAL ONLY: if there is old map data you want to keep, before the first launch run Import-Existing-Map.command and select the old data folder. It refuses to overwrite current map or pairing files. If that folder was already deleted, there is no need to import; create Home once in the new storage.

Do not delete the private Application Support/RoboRoute data folder if you want to keep maps and pairing between future installs. Maps and keys stay local. Never expose the private pairing URL or forward ports. No unattended operation.
DOC
chmod +x "$dir/"*.command
rm -f "$out"
(cd "$work" && zip -qr "$out" "$name")
unzip -tq "$out"
