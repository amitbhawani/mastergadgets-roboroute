#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
fail(){ echo "RoboRoute: $*"; if [ -t 0 ]; then read -rp "Press Enter to close." _ || true; fi; exit 1; }
command -v node >/dev/null || fail "Node.js 20+ is required."
node -e 'process.exit(Number(process.versions.node.split(".")[0])>=20?0:1)' || fail "Node.js 20+ is required."
[ -f node_modules/ws/package.json ] || npm ci --omit=dev --ignore-scripts || fail "Cannot install the locked dependency."
port="${MG_PORT:-8081}"
if node -e 'const s=require("net").connect(Number(process.argv[1]),"127.0.0.1");s.on("connect",()=>{s.destroy();process.exit(0)});s.on("error",()=>process.exit(1));s.setTimeout(700,()=>{s.destroy();process.exit(1)})' "$port"; then
 fail "Port $port is in use. Stop the robot and press Control+C in the existing RoboRoute Terminal before restarting."
fi
# Application code is disposable; the private persistent data is not stored in
# the ZIP/extracted folder and is independent of the installed version.
export MG_DATA_DIR="${MG_DATA_DIR:-$HOME/Library/Application Support/Master Gadgets/RoboRoute}"
umask 077
mkdir -p "$MG_DATA_DIR" || fail "Cannot create the RoboRoute data folder."
printf 'RoboRoute Master Map 1.6.2 — standalone, starts disarmed.\nPrivate saved maps and pairing: %s\n' "$MG_DATA_DIR"
exec node server.mjs --research-live --trace-sensors --room-mapper
