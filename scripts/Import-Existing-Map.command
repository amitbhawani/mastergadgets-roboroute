#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
fail(){ echo "Import stopped: $*"; if [ -t 0 ]; then read -rp "Press Enter to close." _ || true; fi; exit 1; }
destination="${MG_DATA_DIR:-$HOME/Library/Application Support/Master Gadgets/RoboRoute}"
if node -e 'const s=require("net").connect(8081,"127.0.0.1");s.on("connect",()=>{s.destroy();process.exit(0)});s.on("error",()=>process.exit(1));s.setTimeout(700,()=>{s.destroy();process.exit(1)})'; then
 fail "Stop the robot and close the RoboRoute Terminal before importing."
fi
source="${1:-}"
if [ -z "$source" ]; then
 source="$(osascript -e 'POSIX path of (choose folder with prompt "Select the existing RoboRoute data folder (optional).")')" || fail "No folder selected."
fi
node --input-type=module - "$source" "$destination" <<'JS'
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const source=path.resolve(process.argv[2]),dest=path.resolve(process.argv[3]);
assert.notEqual(source,dest,'Source and destination must differ.');
assert.match(fs.readFileSync(path.join(source,'phone-key.txt'),'utf8').trim(),/^[0-9a-f]{48}$/,'Not a recognized pairing data folder.');
// Import only private map files with known names, not code or telemetry logs.
const files=fs.readdirSync(source,{withFileTypes:true}).filter(e=>e.isFile()&&(e.name==='phone-key.txt'||e.name==='live-routes.json'||e.name.startsWith('live-routes.json.'))&&!e.name.endsWith('.tmp')).map(e=>e.name);
assert.ok(files.includes('live-routes.json'),'No saved route/map in selected folder.');
fs.mkdirSync(dest,{recursive:true,mode:0o700});
assert.ok(files.every(f=>!fs.existsSync(path.join(dest,f))),'Destination already has map or pairing data. Import will not overwrite it.');
const created=[];
try{for(const f of files){const p=path.join(dest,f);fs.copyFileSync(path.join(source,f),p,fs.constants.COPYFILE_EXCL);created.push(p);fs.chmodSync(p,0o600);}}
catch(e){for(const p of created)try{fs.unlinkSync(p)}catch{}throw e;}
console.log('Copied existing map, route and pairing files. Original files unchanged.');
JS
echo "Open Start-Live-Robot.command now."
if [ -t 0 ]; then read -rp "Press Enter to close." _ || true; fi
