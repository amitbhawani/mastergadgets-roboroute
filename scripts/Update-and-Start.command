#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
SOURCE="$PWD/payload"
FILES=(odometry.mjs public/home-marker.png public/marker.html public/marker.css test/persistent.test.mjs engine.mjs server.mjs route-store.mjs simulator.mjs public/app.js public/index.html public/style.css package.json package-lock.json test/engine.test.mjs test/integration.test.mjs test/keyboard-input.test.mjs test/lease-integration.test.mjs test/storage.test.mjs README.md CHANGELOG.md docs/SETUP.md docs/UPSTREAM-CONTROL-AUDIT.md HARDWARE-AND-ACCEPTANCE.md TEST-RESULTS.txt)
fail(){ echo "Update stopped: $*"; if [ -t 0 ]; then read -rp "Press Enter to close." _ || true; fi; exit 1; }
echo "Master Gadgets RoboRoute — Mac RC22 update"
command -v node >/dev/null || fail "Node.js 20+ is required."
node -e 'process.exit(Number(process.versions.node.split(".")[0])>=20?0:1)' || fail "Node.js 20+ is required."
valid(){ node -e 'try {const fs=require("fs"),p=process.argv[1];const v=JSON.parse(fs.readFileSync(p+"/package.json"));if(v.name!=="mastergadgets-roboroute"||!["2.0.0-rc.2","2.0.0-rc.3","2.0.0-rc.4","2.0.0-rc.5","2.0.0-rc.6","2.0.0-rc.7","2.0.0-rc.8","2.0.0-rc.9","2.0.0-rc.10","2.0.0-rc.11","2.0.0-rc.12","2.0.0-rc.13","2.0.0-rc.14","2.0.0-rc.15","2.0.0-rc.16","2.0.0-rc.17","2.0.0-rc.18","2.0.0-rc.19","2.0.0-rc.20","2.0.0-rc.21","2.0.0-rc.22"].includes(v.version)||!fs.existsSync(p+"/Start-Live-Robot.command")||!(/^[0-9a-f]{48}$/.test(fs.readFileSync(p+"/data/phone-key.txt","utf8").trim())))process.exit(1)}catch(e){process.exit(1)}' "$1"; }
target="${1:-}"
if [ -z "$target" ]; then
  shopt -s nullglob
  candidates=()
  for d in "$HOME"/Downloads/*; do
    if [ -d "$d" ] && valid "$d"; then candidates+=("$d"); fi
  done
  if [ "${#candidates[@]}" -eq 1 ]; then target="${candidates[0]}"; else
    target="$(osascript -e 'POSIX path of (choose folder with prompt "Select your existing RoboRoute folder containing Start-Live-Robot.command.")')" || fail "No folder selected."
  fi
fi
valid "$target" || fail "Select the existing RoboRoute folder with its original pairing data."
# The server must be stopped before changing any file. Never kill it automatically.
if node -e 'const s=require("net").connect(8081,"127.0.0.1");s.on("connect",()=>{s.destroy();process.exit(0)});s.on("error",()=>process.exit(1));s.setTimeout(700,()=>{s.destroy();process.exit(1)})'; then
  fail "Port 8081 is in use. In the OLD RoboRoute Terminal press Control+C, then double-click this updater again."
fi
for f in "${FILES[@]}"; do [ -f "$SOURCE/$f" ] || fail "Incomplete update. Extract the whole ZIP."; done
for f in odometry.mjs engine.mjs server.mjs route-store.mjs public/app.js; do node --check "$SOURCE/$f" || fail "Update file did not pass syntax validation."; done
umask 077
backup="$(mktemp -d "$target/data/backups-rc22-XXXXXXXX")" || fail "Could not create backup."
for f in "${FILES[@]}"; do
  if [ -f "$target/$f" ]; then mkdir -p "$backup/$(dirname "$f")"; cp -p "$target/$f" "$backup/$f" || fail "Backup failed; nothing was updated."; fi
done
rollback(){ for f in "${FILES[@]}"; do if [ -f "$backup/$f" ]; then cp -p "$backup/$f" "$target/$f" || true; else rm -f "$target/$f"; fi; done; }
for f in "${FILES[@]}"; do
  if ! mkdir -p "$target/$(dirname "$f")" || ! cp "$SOURCE/$f" "$target/$f"; then rollback; fail "Update failed; restored the previous files."; fi
done
echo "RC22 installed. Your Huawei pairing key and route data were preserved."
if [ "${2:-}" = "--no-start" ]; then exit 0; fi
echo "Opening the updated Mac server. Use the new 3-digit access code."
exec /bin/bash "$target/Start-Live-Robot.command"
