#!/bin/bash
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=20?0:1)'; then
  echo "Node.js 20+ is required."; read -rp "Press Enter to close." || true; exit 1
fi
if [ ! -d node_modules/ws ]; then npm ci --omit=dev; fi
if node -e 'const s=require("net").connect(8081,"127.0.0.1");s.on("connect",()=>{s.destroy();process.exit(0)});s.on("error",()=>process.exit(1));s.setTimeout(700,()=>{s.destroy();process.exit(1)})'; then
 echo "An existing RoboRoute server is running. Stop the robot and press Control+C in the OLD Terminal, then open this launcher again."; read -rp "Press Enter to close." || true; exit 1
fi
echo "RoboRoute Map Pilot 1.3 — supervised LIVE hardware testing; starts disarmed."
echo "Fresh installation uses its own private map and pairing folder. Existing RoboRoute folders stay untouched."
exec node server.mjs --research-live --trace-sensors
