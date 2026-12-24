#!/usr/bin/env bash
set -euo pipefail

# Idempotent, reproducible setup for the Official Upstream PureScript 0.15.17 Test Suite.
# 1. Shallow-clones purescript/purescript at tag v0.15.17 into tests/upstream/.vendor/purescript-0.15.17/
# 2. Fetches the official tests/support package-set libraries via spago into tests/upstream/.vendor/support/
# 3. Verifies stock /opt/homebrew/bin/purs 0.15.17 compiles all support libraries cleanly.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENDOR_DIR="${SCRIPT_DIR}/.vendor"
PURS_REPO_URL="https://github.com/purescript/purescript.git"
PURS_TAG="v0.15.17"
PURS_COMMIT="84157b377d3ca712c27bfe181dc16c4c8a3b8000"
PURS_REPO_DIR="${VENDOR_DIR}/purescript-0.15.17"
SUPPORT_DIR="${VENDOR_DIR}/support"
PURS_BIN="${PURS_BIN:-/opt/homebrew/bin/purs}"
SPAGO_BIN="${SPAGO_BIN:-/opt/homebrew/bin/spago}"

mkdir -p "${VENDOR_DIR}"

sha256_file() {
  shasum -a 256 "$1" | awk '{print $1}'
}

echo "==> [1/3] Upstream PureScript ${PURS_TAG} repository"
if [[ -d "${PURS_REPO_DIR}/.git" && "$(git -C "${PURS_REPO_DIR}" rev-parse HEAD 2>/dev/null || true)" == "${PURS_COMMIT}" ]]; then
  echo "    OK: purescript ${PURS_TAG} (${PURS_COMMIT}) already checked out"
else
  echo "    Cloning ${PURS_REPO_URL} @ ${PURS_TAG}..."
  rm -rf "${PURS_REPO_DIR}"
  git clone --quiet --depth 1 --branch "${PURS_TAG}" "${PURS_REPO_URL}" "${PURS_REPO_DIR}"
  ACTUAL_COMMIT="$(git -C "${PURS_REPO_DIR}" rev-parse HEAD)"
  if [[ "${ACTUAL_COMMIT}" != "${PURS_COMMIT}" ]]; then
    echo "ERROR: purescript ${PURS_TAG} commit mismatch (${ACTUAL_COMMIT} != ${PURS_COMMIT})" >&2
    exit 1
  fi
  echo "    Checked out purescript ${PURS_TAG} (${ACTUAL_COMMIT})"
fi

echo "==> [2/3] Official support libraries (tests/support/spago.yaml)"
SRC_SUPPORT="${PURS_REPO_DIR}/tests/support"
mkdir -p "${SUPPORT_DIR}"
cp "${SRC_SUPPORT}/spago.yaml" "${SUPPORT_DIR}/spago.yaml"
rm -rf "${SUPPORT_DIR}/psci"
cp -R "${SRC_SUPPORT}/psci" "${SUPPORT_DIR}/psci"
# Create empty src dir so spago fetch succeeds cleanly without complaining about missing src/
mkdir -p "${SUPPORT_DIR}/src"

SPAGO_YAML_SHA="$(sha256_file "${SUPPORT_DIR}/spago.yaml")"
FETCH_STAMP="${SUPPORT_DIR}/.support-fetched-${SPAGO_YAML_SHA}"

if [[ -f "${FETCH_STAMP}" && -d "${SUPPORT_DIR}/.spago/p" ]]; then
  echo "    OK: support libraries already fetched (spago.yaml sha256=${SPAGO_YAML_SHA:0:12}...)"
else
  echo "    Running spago fetch in ${SUPPORT_DIR}..."
  rm -rf "${SUPPORT_DIR}/.spago"
  (cd "${SUPPORT_DIR}" && "${SPAGO_BIN}" fetch)
  rm -f "${SUPPORT_DIR}"/.support-fetched-*
  touch "${FETCH_STAMP}"
  echo "    Fetched support libraries cleanly"
fi

echo "==> [3/3] Verifying stock purs 0.15.17 compiles support libraries cleanly"
PURS_OUT="${SUPPORT_DIR}/output-purs"
PURS_VER="$("${PURS_BIN}" --version)"
VERIFY_STAMP="${SUPPORT_DIR}/.support-verified-${SPAGO_YAML_SHA}"

if [[ -f "${VERIFY_STAMP}" && -d "${PURS_OUT}" ]]; then
  echo "    OK: stock purs (${PURS_VER}) already verified support libs in ${PURS_OUT}"
else
  rm -rf "${PURS_OUT}"
  SUPPORT_FILES=()
  while IFS= read -r f; do
    SUPPORT_FILES+=("$f")
  done < <(find "${SUPPORT_DIR}/psci" "${SUPPORT_DIR}/.spago/p" -name '*.purs' | sort)

  echo "    Compiling ${#SUPPORT_FILES[@]} support .purs files with ${PURS_BIN} (${PURS_VER})..."
  "${PURS_BIN}" compile --codegen js -o "${PURS_OUT}" "${SUPPORT_FILES[@]}"
  rm -f "${SUPPORT_DIR}"/.support-verified-*
  touch "${VERIFY_STAMP}"
  echo "    Verified: stock purs compiled ${#SUPPORT_FILES[@]} support modules cleanly"
fi

SUPPORT_COUNT="$(find "${SUPPORT_DIR}/psci" "${SUPPORT_DIR}/.spago/p" -name '*.purs' | wc -l | tr -d ' ')"
echo "==> Upstream setup complete: tag=${PURS_TAG}, support_modules=${SUPPORT_COUNT}"
