#!/usr/bin/env bash
set -euo pipefail

# Idempotent, reproducible setup for real-world Spago 1.0.6 ecosystem suites:
#   1. codec-suite   (package-set 87.8.0, locked spago.lock)
#   2. halogen-suite (package-set 87.8.0, locked spago.lock)
#   3. core-tests    (package-set 87.8.0, locked spago.lock)
#   4. spago-self    (pinned purescript/spago @ tag 1.0.6 / commit 641bf5f8...)
#
# All fetched packages (.spago/) and cloned repos (.vendor/) are gitignored.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MANIFEST="${SCRIPT_DIR}/manifest.json"
VENDOR_DIR="${SCRIPT_DIR}/.vendor"

mkdir -p "${VENDOR_DIR}"

read_manifest() {
  node -e '
    const fs = require("node:fs");
    const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const parts = process.argv[2].split(".");
    let v = m;
    for (const p of parts) v = v[p];
    process.stdout.write(String(v));
  ' "${MANIFEST}" "$1"
}

sha256_file() {
  shasum -a 256 "$1" | awk '{print $1}'
}

fetch_suite() {
  local name="$1"
  local rel_dir="$2"
  local expected_sha="$3"
  local suite_dir="${SCRIPT_DIR}/${rel_dir}"
  local lock_file="${suite_dir}/spago.lock"
  local stamp_file="${suite_dir}/.spago/.ready-${expected_sha}"

  if [[ ! -f "${lock_file}" ]]; then
    echo "ERROR: Missing lockfile ${lock_file}" >&2
    exit 1
  fi
  local actual_sha
  actual_sha="$(sha256_file "${lock_file}")"
  if [[ "${actual_sha}" != "${expected_sha}" ]]; then
    echo "ERROR: ${name} spago.lock SHA-256 mismatch (${actual_sha} != ${expected_sha})" >&2
    exit 1
  fi

  if [[ -f "${stamp_file}" && -d "${suite_dir}/.spago/p" ]]; then
    echo "    OK: ${name} dependencies already fetched (lock=${expected_sha:0:12}...)"
  else
    (cd "${suite_dir}" && spago fetch >/dev/null)
    if [[ "$(sha256_file "${lock_file}")" != "${expected_sha}" ]]; then
      echo "ERROR: spago fetch mutated ${lock_file}!" >&2
      exit 1
    fi
    rm -f "${suite_dir}/.spago"/.ready-*
    touch "${stamp_file}"
    echo "    Fetched ${name} dependencies (lock=${expected_sha:0:12}...)"
  fi
}

echo "==> [1/4] Setting up codec-suite"
fetch_suite "codec-suite" "codec-suite" "$(read_manifest targets.codec-suite.spagoLockSha256)"

echo "==> [2/4] Setting up halogen-suite"
fetch_suite "halogen-suite" "halogen-suite" "$(read_manifest targets.halogen-suite.spagoLockSha256)"

echo "==> [3/4] Setting up core-tests"
fetch_suite "core-tests" "core-tests" "$(read_manifest targets.core-tests.spagoLockSha256)"

echo "==> [4/4] Setting up spago-self (pinned purescript/spago 1.0.6)"
SPAGO_REPO="$(read_manifest targets.spago-self.repo)"
SPAGO_COMMIT="$(read_manifest targets.spago-self.gitCommit)"
SPAGO_LOCK_SHA="$(read_manifest targets.spago-self.spagoLockSha256)"
SPAGO_DIR="${VENDOR_DIR}/spago-src"

if [[ -d "${SPAGO_DIR}/.git" && "$(git -C "${SPAGO_DIR}" rev-parse HEAD 2>/dev/null || true)" == "${SPAGO_COMMIT}" ]]; then
  echo "    OK: purescript/spago @ ${SPAGO_COMMIT} already checked out"
else
  rm -rf "${SPAGO_DIR}"
  mkdir -p "${SPAGO_DIR}"
  git -C "${SPAGO_DIR}" init -q
  git -C "${SPAGO_DIR}" remote add origin "${SPAGO_REPO}"
  git -C "${SPAGO_DIR}" fetch -q --depth 1 origin "${SPAGO_COMMIT}"
  git -C "${SPAGO_DIR}" checkout -q FETCH_HEAD
  ACTUAL_COMMIT="$(git -C "${SPAGO_DIR}" rev-parse HEAD)"
  if [[ "${ACTUAL_COMMIT}" != "${SPAGO_COMMIT}" ]]; then
    echo "ERROR: purescript/spago commit mismatch (${ACTUAL_COMMIT} != ${SPAGO_COMMIT})" >&2
    exit 1
  fi
  echo "    Checked out purescript/spago @ ${ACTUAL_COMMIT}"
fi

fetch_suite "spago-self" ".vendor/spago-src" "${SPAGO_LOCK_SHA}"

echo "==> Ecosystem setup complete."
