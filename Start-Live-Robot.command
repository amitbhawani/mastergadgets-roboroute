#!/bin/bash
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then echo "Install Node.js 20+ from https://nodejs.org/"; read -rp "Press Enter to close."; exit 1; fi
if [ ! -d node_modules/ws ]; then npm ci --omit=dev; fi
echo "Starting LIVE, disarmed. Stop previous MG/OpenBot servers first."
node server.mjs
