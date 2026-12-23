#!/usr/bin/env bash
set -euo pipefail

# Idempotent, reproducible setup for Phase 0A oracles and benchmark corpus.
# Fetches pinned artifacts into gitignored tests/oracles/.vendor/ and verifies
# every commit SHA and SHA-256 digest against tests/oracles/manifest.json.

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

echo "==> [1/4] Pinned purs-backend-es CLI tarball"
BES_VERSION="$(read_manifest pursBackendEs.version)"
BES_URL="$(read_manifest pursBackendEs.npmTarballUrl)"
BES_SHA256="$(read_manifest pursBackendEs.npmTarballSha256)"
BES_DIR="${VENDOR_DIR}/purs-backend-es"
BES_TGZ="${VENDOR_DIR}/purs-backend-es-${BES_VERSION}.tgz"
BES_BIN="${BES_DIR}/package/index.js"

if [[ -f "${BES_BIN}" && -f "${BES_TGZ}" && "$(sha256_file "${BES_TGZ}")" == "${BES_SHA256}" ]]; then
  echo "    OK: purs-backend-es ${BES_VERSION} already installed & digest verified"
else
  echo "    Fetching ${BES_URL}..."
  curl -fsSL "${BES_URL}" -o "${BES_TGZ}.tmp"
  ACTUAL_SHA="$(sha256_file "${BES_TGZ}.tmp")"
  if [[ "${ACTUAL_SHA}" != "${BES_SHA256}" ]]; then
    rm -f "${BES_TGZ}.tmp"
    echo "ERROR: purs-backend-es tarball SHA-256 mismatch!" >&2
    echo "  expected: ${BES_SHA256}" >&2
    echo "  actual:   ${ACTUAL_SHA}" >&2
    exit 1
  fi
  mv "${BES_TGZ}.tmp" "${BES_TGZ}"
  rm -rf "${BES_DIR}"
  mkdir -p "${BES_DIR}"
  tar -xzf "${BES_TGZ}" -C "${BES_DIR}"
  chmod +x "${BES_BIN}"
  echo "    Installed & verified purs-backend-es ${BES_VERSION} (sha256=${ACTUAL_SHA})"
fi

echo "==> [2/4] Pinned purescript-backend-optimizer repo (+ backend-es/test-snapshots)"
BES_REPO="$(read_manifest pursBackendEs.repo)"
BES_COMMIT="$(read_manifest pursBackendEs.gitCommit)"
BES_REPO_DIR="${VENDOR_DIR}/purescript-backend-optimizer"
SNAPSHOTS_SUBDIR="$(read_manifest pursBackendEs.snapshotsSubdir)"

if [[ -d "${BES_REPO_DIR}/.git" && "$(git -C "${BES_REPO_DIR}" rev-parse HEAD 2>/dev/null || true)" == "${BES_COMMIT}" && -d "${BES_REPO_DIR}/${SNAPSHOTS_SUBDIR}" ]]; then
  echo "    OK: purescript-backend-optimizer @ ${BES_COMMIT} already checked out"
else
  rm -rf "${BES_REPO_DIR}"
  mkdir -p "${BES_REPO_DIR}"
  git -C "${BES_REPO_DIR}" init -q
  git -C "${BES_REPO_DIR}" remote add origin "${BES_REPO}"
  git -C "${BES_REPO_DIR}" fetch -q --depth 1 origin "${BES_COMMIT}"
  git -C "${BES_REPO_DIR}" checkout -q FETCH_HEAD
  ACTUAL_COMMIT="$(git -C "${BES_REPO_DIR}" rev-parse HEAD)"
  if [[ "${ACTUAL_COMMIT}" != "${BES_COMMIT}" ]]; then
    echo "ERROR: purescript-backend-optimizer commit mismatch (${ACTUAL_COMMIT} != ${BES_COMMIT})" >&2
    exit 1
  fi
  if [[ ! -d "${BES_REPO_DIR}/${SNAPSHOTS_SUBDIR}" ]]; then
    echo "ERROR: missing ${SNAPSHOTS_SUBDIR} in purescript-backend-optimizer" >&2
    exit 1
  fi
  echo "    Checked out purescript-backend-optimizer @ ${ACTUAL_COMMIT}"
fi

echo "==> [3/4] Pinned PureScript 0.15.17 package-set snapshot"
PKGSET_VER="$(read_manifest packageSet.version)"
PKGSET_URL="$(read_manifest packageSet.rawUrl)"
PKGSET_SHA256="$(read_manifest packageSet.sha256)"
PKGSET_FILE="${VENDOR_DIR}/package-set-${PKGSET_VER}.json"

if [[ -f "${PKGSET_FILE}" && "$(sha256_file "${PKGSET_FILE}")" == "${PKGSET_SHA256}" ]]; then
  echo "    OK: package-set ${PKGSET_VER} already fetched & digest verified"
else
  echo "    Fetching ${PKGSET_URL}..."
  curl -fsSL "${PKGSET_URL}" -o "${PKGSET_FILE}.tmp"
  ACTUAL_SHA="$(sha256_file "${PKGSET_FILE}.tmp")"
  if [[ "${ACTUAL_SHA}" != "${PKGSET_SHA256}" ]]; then
    rm -f "${PKGSET_FILE}.tmp"
    echo "ERROR: package-set ${PKGSET_VER} SHA-256 mismatch!" >&2
    echo "  expected: ${PKGSET_SHA256}" >&2
    echo "  actual:   ${ACTUAL_SHA}" >&2
    exit 1
  fi
  mv "${PKGSET_FILE}.tmp" "${PKGSET_FILE}"
  echo "    Fetched & verified package-set ${PKGSET_VER} (sha256=${ACTUAL_SHA})"
fi

echo "==> [4/4] Pinned multi-module PureScript 0.15.17 corpus"
CORPUS_SRC="${SCRIPT_DIR}/corpus"
CORPUS_DIR="${VENDOR_DIR}/corpus"
LOCK_SHA256="$(read_manifest packageSet.corpus.spagoLockSha256)"
STAMP_FILE="${CORPUS_DIR}/.corpus-ready-${LOCK_SHA256}"

mkdir -p "${CORPUS_DIR}/src"
cp "${CORPUS_SRC}/spago.yaml" "${CORPUS_DIR}/spago.yaml"
cp "${CORPUS_SRC}/spago.lock" "${CORPUS_DIR}/spago.lock"
cp "${CORPUS_SRC}/src/"*.purs "${CORPUS_DIR}/src/"

ACTUAL_LOCK_SHA="$(sha256_file "${CORPUS_DIR}/spago.lock")"
if [[ "${ACTUAL_LOCK_SHA}" != "${LOCK_SHA256}" ]]; then
  echo "ERROR: corpus spago.lock SHA-256 mismatch (${ACTUAL_LOCK_SHA} != ${LOCK_SHA256})" >&2
  exit 1
fi

if [[ -f "${STAMP_FILE}" && -d "${CORPUS_DIR}/.spago/p" ]]; then
  echo "    OK: corpus dependencies already fetched (lock sha256=${LOCK_SHA256:0:12}...)"
else
  (cd "${CORPUS_DIR}" && spago fetch >/dev/null)
  if [[ "$(sha256_file "${CORPUS_DIR}/spago.lock")" != "${LOCK_SHA256}" ]]; then
    echo "ERROR: spago fetch mutated spago.lock!" >&2
    exit 1
  fi
  rm -f "${CORPUS_DIR}"/.corpus-ready-*
  touch "${STAMP_FILE}"
  echo "    Fetched corpus dependencies from locked package-set ${PKGSET_VER}"
fi

MOD_COUNT="$(find "${CORPUS_DIR}/.spago/p" "${CORPUS_DIR}/src" -name '*.purs' | wc -l | tr -d ' ')"
SNAP_COUNT="$(find "${BES_REPO_DIR}/${SNAPSHOTS_SUBDIR}" -maxdepth 1 -mindepth 1 | wc -l | tr -d ' ')"
echo "==> Setup complete: purs-backend-es=${BES_VERSION}, snapshots=${SNAP_COUNT}, corpus_modules=${MOD_COUNT}"
