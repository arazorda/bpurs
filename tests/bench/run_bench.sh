#!/usr/bin/env bash
set -euo pipefail

# Runs the Phase 0A 4-way benchmark suite against the pinned 360-module
# PureScript 0.15.17 corpus. Ensures vendored oracles are set up first.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ORACLES_DIR="$(cd "${SCRIPT_DIR}/../oracles" && pwd)"

if [[ ! -d "${ORACLES_DIR}/.vendor/corpus/.spago/p" || ! -f "${ORACLES_DIR}/.vendor/purs-backend-es/package/index.js" ]]; then
  echo "==> Vendored oracles missing; running tests/oracles/setup.sh..."
  "${ORACLES_DIR}/setup.sh"
fi

exec node "${SCRIPT_DIR}/bench.mjs" "$@"
