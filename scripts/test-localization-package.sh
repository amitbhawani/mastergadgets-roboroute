#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'if [ -n "${pid:-}" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -rf "$work"' EXIT
bash scripts/package-localization.sh "$work/update.zip"
unzip -q "$work/update.zip" -d "$work"
target="$work/Old RoboRoute # Map"
mkdir -p "$target/data"
printf '%s\n' '{"name":"mastergadgets-roboroute","version":"2.1.0-pilot.1.2"}' > "$target/package.json"
printf '%s\n' 'old launcher' > "$target/Start-Live-Robot.command"
# Fixtures check preservation without any actual household map or key.
printf '%048d\n' 1 > "$target/data/phone-key.txt"
printf '%s\n' '{"test":"original map fixture"}' > "$target/data/live-routes.json"
printf '%s\n' '{"test":"original route versions"}' > "$target/data/live-routes.json.versions"
printf '%s\n' '{"test":"original Home pin"}' > "$target/data/live-routes.json.home-nav"
printf '%s\n' '{"test":"original landmark set"}' > "$target/data/live-routes.json.visual-local-v1"
printf '%s\n' '{"test":"original 3D point set"}' > "$target/data/live-routes.json.spatial-local-v1"
cp -pr "$target/data" "$work/original"
bash "$work/RoboRoute-Mac-v2.1-Pilot1.3-Update/Update-and-Start.command" "$target" --no-start
for f in "$work/original"/*; do cmp -s "$f" "$target/data/$(basename "$f")"; done
for f in engine.mjs server.mjs visual-map.mjs visual-localization.mjs visual-worker.mjs spatial-model.mjs motion-fusion.mjs public/app.js public/index.html; do cmp -s "$f" "$target/$f"; done
# Start the exact bundled server in an isolated directory; no physical robot.
# Existing fixture maps remained untouched by installer.
MG_PORT=18081 MG_PIN=123 MG_DATA_DIR="$work/isolated" node "$target/server.mjs" --research-live > "$work/server.log" 2>&1 &
pid=$!
node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
const base='http://127.0.0.1:18081';
let dashboard=null;
for(let i=0;i<50;i++){try{dashboard=await fetch(base);break;}catch{await new Promise(r=>setTimeout(r,100));}}
assert.ok(dashboard?.ok,'updated live server did not start');
assert.match(await dashboard.text(),/MAP PILOT 1.3/);
const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:'123'})});
assert.equal(login.status,200);
const cookie=login.headers.get('set-cookie').split(';')[0];
const s=await (await fetch(base+'/api/state',{headers:{Cookie:cookie}})).json();
assert.equal(s.live,true);assert.equal(s.connected,false);assert.equal(s.armed,false);
assert.ok(s.spatial&&s.visualLocalization&&s.fusion,'complete localization state missing');
const res=await fetch(base+'/api/spatial',{headers:{Cookie:cookie}});
assert.equal(res.status,200);
console.log('Packaged live server confirmed disarmed; real localization endpoints present.');
JS
echo "In-place package verified, including preserved map, Home, routes, landmarks, 3D sidecar, pairing and disarmed startup."
