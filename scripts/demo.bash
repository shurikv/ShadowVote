#!/usr/bin/env bash
# Boot a local ShadowVote demo: validator + ARX nodes + deployed program.
# After this returns, open the React app at http://localhost:5173 and click
# "Initialize DAO" -> create a proposal -> vote -> finalize.
#
# Requires:
#   - Arcium CLI 0.9.7 installed
#   - Docker daemon running, user in docker group (sg docker -c 'docker ps' works)
#   - The solana-test-validator shim (see docs/local-setup.md)
#
# Run from project root: bash scripts/demo.bash

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "==> arcium build"
sg docker -c "arcium build"

echo
echo "==> arcium localnet (in background, logs to /tmp/shadowvote-localnet.log)"
sg docker -c "arcium localnet" > /tmp/shadowvote-localnet.log 2>&1 &
LOCALNET_PID=$!
trap 'echo; echo "==> stopping localnet (pid=$LOCALNET_PID)"; kill $LOCALNET_PID 2>/dev/null || true' EXIT

echo "    waiting for validator on http://127.0.0.1:8899..."
for i in $(seq 1 120); do
  if curl -fsS -X POST -H "Content-Type: application/json" \
        -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' \
        http://127.0.0.1:8899 >/dev/null 2>&1; then
    echo "    validator up after ${i}s"
    break
  fi
  sleep 1
done

echo
echo "==> Frontend prep"
if [[ ! -f app/.env.local ]]; then
  cp app/.env.local.example app/.env.local
  echo "    seeded app/.env.local for localnet"
fi
if [[ ! -d app/node_modules ]]; then
  ( cd app && npm install )
fi

cat <<'EOM'

==========================================================
ShadowVote local demo is ready.

Next steps:
  1. cd app && npm run dev          # frontend at http://localhost:5173
  2. Connect Phantom set to localhost RPC
  3. Click "Initialize DAO"
  4. Create a proposal, vote, finalize.

Localnet logs: tail -f /tmp/shadowvote-localnet.log
Stop the cluster: kill the PID this script trapped, or just Ctrl+C.

This script holds the localnet process. Press Ctrl+C to tear it down.
==========================================================
EOM

# Hold the foreground until the user breaks
wait $LOCALNET_PID
