#!/usr/bin/env bash
# One-command end-to-end developer verification suite for `bpurs`.
#
# Runs:
#   1. (Optional `--setup`) `tests/oracles/setup.sh` to install pinned oracles & 360-module corpus
#   2. `./scripts/check.sh` (blood-ml translation + stock Blood typecheck)
#   3. `BLOOD_NO_VERDICT_CACHE=1 blood test` (+ optional `--sanitizers`: ASan, UBSan, TSan)
#   4. Temporary `--release` binary build in `/tmp` via `./scripts/build_release.sh`
#   5. All 6 Node.js integration/oracle test suites:
#      - `tests/oracles/run_oracle.mjs`
#      - `tests/oracles/check_frontend.mjs`
#      - `tests/oracles/check_phase3.mjs`
#      - `tests/incremental/run_incremental.mjs`
#      - `tests/phase7/run_phase7.mjs`
#      - `tests/compat/check_hardening.mjs` (Node + Bun, 20 differential programs)
#
# Usage:
#   ./scripts/test_all.sh [OPTIONS]
#
# Options:
#   --setup            Run `tests/oracles/setup.sh` first to fetch pinned oracles & corpus
#   --sanitizers       Also run `blood test` under --asan, --ubsan, and --tsan
#   --skip-translate   Skip `./scripts/check.sh` translation step
#   -h, --help         Show this help message
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export BLOOD="${BLOOD:-/Users/givigelashvili/.blood/bin/blood}"
if [[ ! -x "$BLOOD" ]] && command -v blood >/dev/null 2>&1; then
  BLOOD="$(command -v blood)"
fi
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"

RUN_SETUP=0
RUN_SANITIZERS=0
SKIP_TRANSLATE=0

usage() {
  sed -n '2,24p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --setup)
      RUN_SETUP=1
      shift
      ;;
    --sanitizers)
      RUN_SANITIZERS=1
      shift
      ;;
    --skip-translate)
      SKIP_TRANSLATE=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ ! -x "$BLOOD" ]]; then
  echo "ERROR: blood compiler not found (set BLOOD=/path/to/blood)" >&2
  exit 1
fi
if [[ -z "$NODE_BIN" || ! -x "$NODE_BIN" ]]; then
  echo "ERROR: node runtime not found on PATH (set NODE_BIN=/path/to/node)" >&2
  exit 1
fi

TMP_DIR="$(mktemp -d "/tmp/bpurs-test-all.XXXXXX")"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

BPURS_BIN="${TMP_DIR}/bpurs"
START_TS="$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')"

cd "$ROOT_DIR"

if [[ "$RUN_SETUP" -eq 1 ]]; then
  echo "==> [test_all] Setup: running tests/oracles/setup.sh..."
  "${ROOT_DIR}/tests/oracles/setup.sh"
fi

if [[ "$SKIP_TRANSLATE" -eq 0 ]]; then
  echo "==> [test_all] Step 1/9: ./scripts/check.sh"
  "${ROOT_DIR}/scripts/check.sh"
else
  echo "==> [test_all] Step 1/9: Skipping ./scripts/check.sh (--skip-translate)"
fi

echo "==> [test_all] Step 2/9: BLOOD_NO_VERDICT_CACHE=1 blood test"
BLOOD_NO_VERDICT_CACHE=1 "$BLOOD" test

if [[ "$RUN_SANITIZERS" -eq 1 ]]; then
  echo "==> [test_all] Step 2b: BLOOD_NO_VERDICT_CACHE=1 blood test --asan"
  BLOOD_NO_VERDICT_CACHE=1 "$BLOOD" test --asan

  echo "==> [test_all] Step 2c: BLOOD_NO_VERDICT_CACHE=1 blood test --ubsan"
  BLOOD_NO_VERDICT_CACHE=1 "$BLOOD" test --ubsan

  echo "==> [test_all] Step 2d: BLOOD_NO_VERDICT_CACHE=1 blood test --tsan"
  BLOOD_NO_VERDICT_CACHE=1 "$BLOOD" test --tsan
fi

echo "==> [test_all] Step 3/9: Building temporary --release binary (${BPURS_BIN})..."
"${ROOT_DIR}/scripts/build_release.sh" --skip-translate --opt 3 -o "$BPURS_BIN"

HAS_VENDOR_BES=0
HAS_VENDOR_CORPUS=0
[[ -f "${ROOT_DIR}/tests/oracles/.vendor/purs-backend-es/package/index.js" ]] && HAS_VENDOR_BES=1
[[ -d "${ROOT_DIR}/tests/oracles/.vendor/corpus/.spago/p" ]] && HAS_VENDOR_CORPUS=1

echo "==> [test_all] Step 4/9: tests/oracles/run_oracle.mjs"
if [[ "$HAS_VENDOR_BES" -eq 1 && "$HAS_VENDOR_CORPUS" -eq 1 ]]; then
  "$NODE_BIN" "${ROOT_DIR}/tests/oracles/run_oracle.mjs" --candidate "$BPURS_BIN" --with-corpus-graph
elif [[ "$HAS_VENDOR_BES" -eq 1 ]]; then
  "$NODE_BIN" "${ROOT_DIR}/tests/oracles/run_oracle.mjs" --candidate "$BPURS_BIN"
else
  echo "    Note: tests/oracles/.vendor not installed; running graph/diagnostics/runtime suites (pass --setup for purs-backend-es & 360-module corpus)."
  "$NODE_BIN" "${ROOT_DIR}/tests/oracles/run_oracle.mjs" --candidate "$BPURS_BIN" --suite graph
  "$NODE_BIN" "${ROOT_DIR}/tests/oracles/run_oracle.mjs" --candidate "$BPURS_BIN" --suite diagnostics
  "$NODE_BIN" "${ROOT_DIR}/tests/oracles/run_oracle.mjs" --candidate "$BPURS_BIN" --suite runtime
fi

echo "==> [test_all] Step 5/9: tests/oracles/check_frontend.mjs"
if [[ "$HAS_VENDOR_CORPUS" -eq 1 ]]; then
  "$NODE_BIN" "${ROOT_DIR}/tests/oracles/check_frontend.mjs" --compiler "$BPURS_BIN" --corpus
else
  "$NODE_BIN" "${ROOT_DIR}/tests/oracles/check_frontend.mjs" --compiler "$BPURS_BIN"
fi

echo "==> [test_all] Step 6/9: tests/oracles/check_phase3.mjs"
"$NODE_BIN" "${ROOT_DIR}/tests/oracles/check_phase3.mjs" --compiler "$BPURS_BIN"

echo "==> [test_all] Step 7/9: tests/incremental/run_incremental.mjs"
"$NODE_BIN" "${ROOT_DIR}/tests/incremental/run_incremental.mjs" --compiler "$BPURS_BIN"

echo "==> [test_all] Step 8/9: tests/phase7/run_phase7.mjs"
if [[ "$HAS_VENDOR_CORPUS" -eq 1 ]]; then
  "$NODE_BIN" "${ROOT_DIR}/tests/phase7/run_phase7.mjs" --compiler "$BPURS_BIN"
else
  "$NODE_BIN" "${ROOT_DIR}/tests/phase7/run_phase7.mjs" --compiler "$BPURS_BIN" --skip-corpus
fi

echo "==> [test_all] Step 9/9: tests/compat/check_hardening.mjs"
"$NODE_BIN" "${ROOT_DIR}/tests/compat/check_hardening.mjs" --compiler "$BPURS_BIN"

END_TS="$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')"
ELAPSED="$(python3 -c "print(f'{($END_TS - $START_TS):.2f}')")"
echo "==> [test_all] ALL SUITES PASSED cleanly in ${ELAPSED}s!"
