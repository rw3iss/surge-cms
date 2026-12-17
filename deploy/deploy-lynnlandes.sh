#!/usr/bin/env bash
#
# Deploy the working tree to the Lynn Landes client site → https://lynnlandes.ryanweiss.net
#
# Same box and same steps as the demo (rsync → pnpm build → restart → health
# check), so this only points deploy-demo.sh at the lynnlandes instance:
# app dir /var/www/lynnlandes, service lynnlandes (node :3005), DB lynnlandes,
# Valkey db 9. `.env`, uploads and data on the server are never touched.
#
# Usage:  ./deploy/deploy-lynnlandes.sh
#
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

DEMO_SSH="${LYNN_SSH:-rw3iss@162.35.181.92}" \
DEMO_REMOTE="${LYNN_REMOTE:-/var/www/lynnlandes}" \
DEMO_HOST="${LYNN_HOST:-lynnlandes.ryanweiss.net}" \
DEMO_SERVICE="${LYNN_SERVICE:-lynnlandes}" \
  exec "$ROOT/deploy/deploy-demo.sh"
