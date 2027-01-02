#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
SOURCE="$PWD/payload"
FILES=(engine.mjs server.mjs location-finder.mjs public/app.js public/index.html public/style.css package.json package-lock.json Start-Live-Robot.command README.md CHANGELOG.md)
fail(){ echo "Update stopped: $*"; if [ -t 0 ]; then read -rp "Press Enter to close." _ || true; fi; exit 1; }
echo "Master Gadgets RoboRoute — Mac Pilot 1.2 continuous mapping update"
command -v node >/dev/null || fail "Node.js 20+ is required."
node -e 'process.exit(Number(process.versions.node.split(".")[0])>=20?0:1)' || fail "Node.js 20+ is required."
valid(){ node -e 'try {const fs=require("fs"),p=process.argv[1];const v=JSON.parse(fs.readFileSync(p+"/package.json"));if(v.name!=="mastergadgets-roboroute"||!["2.1.0-pilot.1.1","2.1.0-pilot.1.2"].includes(v.version)||!fs.existsSync(p+"/Start-Live-Robot.command")||!(/^[0-9a-f]{48}$/.test(fs.readFileSync(p+"/data/phone-key.txt","utf8").trim())))process.exit(1)}catch(e){process.exit(1)}' "$1"; }
target="${1:-}"
if [ -z "$target" ]; then
  shopt -s nullglob
  candidates=()
  for d in "$HOME"/Downloads/*; do
    if [ -d "$d" ] && valid "$d"; then candidates+=("$d"); fi
  done
  if [ "${#candidates[@]}" -eq 1 ]; then target="${candidates[0]}"; else
    target="$(osascript -e 'POSIX path of (choose folder with prompt "Select the existing RoboRoute Map Pilot 1.1 folder that contains your saved map.")')" || fail "No folder selected."
  fi
fi
valid "$target" || fail "Select the existing Map Pilot 1.1 folder with its pairing data."
running(){ node -e 'const s=require("net").connect(8081,"127.0.0.1");s.on("connect",()=>{s.destroy();process.exit(0)});s.on("error",()=>process.exit(1));s.setTimeout(700,()=>{s.destroy();process.exit(1)})'; }
if running; then
  echo "Stop the robot, then press Control+C in the OLD RoboRoute Terminal. This saves the existing map."
  read -rp "Press Enter when the old server is stopped." _
  if running; then fail "Port 8081 remains in use. Stop the old server first."; fi
fi
for f in "${FILES[@]}"; do [ -f "$SOURCE/$f" ] || fail "Incomplete update. Extract this entire ZIP."; done
for f in engine.mjs server.mjs location-finder.mjs public/app.js; do node --check "$SOURCE/$f" || fail "Update syntax validation failed."; done
umask 077
backup="$(mktemp -d "$target/data/backup-pilot-1.2-XXXXXXXX")" || fail "Could not create private backup."
for f in "${FILES[@]}"; do
  if [ -f "$target/$f" ]; then mkdir -p "$backup/code/$(dirname "$f")"; cp -p "$target/$f" "$backup/code/$f" || fail "Backup failed; code not updated."; fi
done
mkdir -p "$backup/maps"
for f in "$target"/data/live-routes.json* "$target"/data/phone-key.txt; do
  if [ -f "$f" ]; then cp -p "$f" "$backup/maps/" || fail "Map backup failed; code not updated."; fi
done
rollback(){ for f in "${FILES[@]}"; do if [ -f "$backup/code/$f" ]; then cp -p "$backup/code/$f" "$target/$f" || true; else rm -f "$target/$f"; fi; done; }
for f in "${FILES[@]}"; do
  if ! mkdir -p "$target/$(dirname "$f")" || ! cp -p "$SOURCE/$f" "$target/$f"; then rollback; fail "Update failed; old code restored."; fi
done
for f in "$backup"/maps/*; do
  if [ -f "$f" ] && ! cmp -s "$f" "$target/data/$(basename "$f")"; then rollback; fail "Saved map changed unexpectedly. Backup retained."; fi
done
echo "Map and pairing data verified unchanged. Android APK does not need updating."
if [ "${2:-}" = "--no-start" ]; then exit 0; fi
exec /bin/bash "$target/Start-Live-Robot.command"
