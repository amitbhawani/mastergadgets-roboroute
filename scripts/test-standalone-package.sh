#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'if [ -n "${pid:-}" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -rf "$work"' EXIT
export HOME="$work/new-home"
mkdir -p "$HOME" "$work/first" "$work/next"
bash scripts/package-standalone.sh "$work/full.zip"
unzip -q "$work/full.zip" -d "$work/first"
unzip -q "$work/full.zip" -d "$work/next"
app=RoboRoute-Mac-v2.1-Pilot1.3-Full
data="$HOME/Library/Application Support/Master Gadgets/RoboRoute"
check_server(){
 node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
const base='http://127.0.0.1:18082';
let dashboard=null;
for(let i=0;i<60;i++){try{dashboard=await fetch(base);break;}catch{await new Promise(r=>setTimeout(r,100));}}
assert.ok(dashboard?.ok,'standalone server did not start');
assert.match(await dashboard.text(),/MAP PILOT 1.3/);
const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:'123'})});
assert.equal(login.status,200);
const cookie=login.headers.get('set-cookie').split(';')[0];
const s=await (await fetch(base+'/api/state',{headers:{Cookie:cookie}})).json();
assert.equal(s.live,true);assert.equal(s.connected,false);assert.equal(s.armed,false);
assert.ok(s.spatial&&s.visualLocalization&&s.fusion);
assert.equal((await fetch(base+'/api/spatial',{headers:{Cookie:cookie}})).status,200);
assert.equal((await fetch(base+'/api/room')).status,401);
assert.equal((await fetch(base+'/api/room',{headers:{Cookie:cookie}})).status,200);
JS
}
MG_PORT=18082 MG_PIN=123 bash "$work/first/$app/Start-Live-Robot.command" >"$work/server1.log" 2>&1 &
pid=$!
check_server
test -s "$data/phone-key.txt"
test ! -e "$work/first/$app/data"
cp -p "$data/phone-key.txt" "$work/original-key"
kill "$pid"; wait "$pid" || true; pid=
rm -rf "$work/first"
# A new installation is independent of the removed folder. Storage is retained.
printf '%s\n' '{"validation":"test map fixture, not actual household data"}' > "$data/live-routes.json"
cp -p "$data/live-routes.json" "$work/original-map"
MG_PORT=18082 MG_PIN=123 bash "$work/next/$app/Start-Live-Robot.command" >"$work/server2.log" 2>&1 &
pid=$!
check_server
cmp "$work/original-key" "$data/phone-key.txt"
cmp "$work/original-map" "$data/live-routes.json"
kill "$pid"; wait "$pid" || true; pid=
# Optional import is opt-in and refuses to overwrite.
MG_DATA_DIR="$work/imported" bash "$work/next/$app/Import-Existing-Map.command" "$data"
cmp "$data/phone-key.txt" "$work/imported/phone-key.txt"
cmp "$data/live-routes.json" "$work/imported/live-routes.json"
if MG_DATA_DIR="$work/imported" bash "$work/next/$app/Import-Existing-Map.command" "$data" >/dev/null 2>&1; then
  echo "Import unexpectedly overwrote the active data folder" >&2; exit 1
fi
echo 'Standalone ZIP started disarmed with no previous installation; key and map preserved after deleting application folder and replacing it. Optional import verified.'
