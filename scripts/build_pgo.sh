#!/usr/bin/env bash
# Profile-Guided Optimization (PGO) release builder for `bpurs` using Blood 0.0.20's
# `--pgo generate=<DIR>` / `--pgo use=<PATH>` workflow.
#
# Trains an instrumented `bpurs` binary on the pinned 360-module PureScript 0.15.17
# ecosystem corpus (strictly inside a temporary /tmp directory), merges `.profraw`
# profiles with `llvm-profdata`, and compiles a PGO-optimized release binary.
#
# Usage:
#   ./scripts/build_pgo.sh [OPTIONS]
#
# Options:
#   --opt <3|z>            Optimization level (default: 3)
#   --lto <full|thin|none> Link-time optimization mode (default: none)
#   --strip                Strip symbols after linking (default: on)
#   --no-strip             Keep symbols unstripped
#   -o, --output <path>    Output binary path (default: ./bpurs)
#   --skip-translate       Skip `blood-ml check` workspace translation
#   --corpus <dir>         Path to PureScript training corpus (default: tests/oracles/.vendor/corpus)
#   --keep-tmp             Keep temporary /tmp PGO workspace after completion
#   -h, --help             Show this help message
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BLOOD_ML="${BLOOD_ML:-/Users/givigelashvili/Development/mlblood/blood-ml}"
if [[ ! -x "$BLOOD_ML" ]] && command -v blood-ml >/dev/null 2>&1; then
  BLOOD_ML="$(command -v blood-ml)"
fi
BLOOD="${BLOOD:-/Users/givigelashvili/.blood/bin/blood}"
if [[ ! -x "$BLOOD" ]] && command -v blood >/dev/null 2>&1; then
  BLOOD="$(command -v blood)"
fi

OPT="3"
LTO="none"
DO_STRIP=1
OUT_PATH="./bpurs"
SKIP_TRANSLATE=0
CORPUS_DIR=""
KEEP_TMP=0

usage() {
  sed -n '2,21p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --opt)
      [[ $# -ge 2 ]] || { echo "ERROR: --opt requires a value" >&2; exit 2; }
      OPT="$2"
      shift 2
      ;;
    --opt=*)
      OPT="${1#*=}"
      shift
      ;;
    --lto)
      [[ $# -ge 2 ]] || { echo "ERROR: --lto requires a value" >&2; exit 2; }
      LTO="$2"
      shift 2
      ;;
    --lto=*)
      LTO="${1#*=}"
      shift
      ;;
    --strip)
      DO_STRIP=1
      shift
      ;;
    --no-strip)
      DO_STRIP=0
      shift
      ;;
    -o|--output)
      [[ $# -ge 2 ]] || { echo "ERROR: $1 requires a path" >&2; exit 2; }
      OUT_PATH="$2"
      shift 2
      ;;
    -o=*|--output=*)
      OUT_PATH="${1#*=}"
      shift
      ;;
    --skip-translate)
      SKIP_TRANSLATE=1
      shift
      ;;
    --corpus)
      [[ $# -ge 2 ]] || { echo "ERROR: --corpus requires a directory" >&2; exit 2; }
      CORPUS_DIR="$2"
      shift 2
      ;;
    --corpus=*)
      CORPUS_DIR="${1#*=}"
      shift
      ;;
    --keep-tmp)
      KEEP_TMP=1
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

case "$OPT" in
  0|1|2|3|s|z) ;;
  *)
    echo "ERROR: Invalid --opt '$OPT' (expected 3|z, or 0|1|2|s)" >&2
    exit 2
    ;;
esac

case "$LTO" in
  none|off) BLOOD_LTO="off" ;;
  thin)     BLOOD_LTO="thin" ;;
  full)     BLOOD_LTO="full" ;;
  *)
    echo "ERROR: Invalid --lto '$LTO' (expected full|thin|none)" >&2
    exit 2
    ;;
esac

if [[ ! -x "$BLOOD" ]]; then
  echo "ERROR: blood compiler not found (set BLOOD=/path/to/blood)" >&2
  exit 1
fi

# Verify Blood supports --pgo generate/use.
if ! "$BLOOD" build --help 2>&1 | grep -q -- '--pgo'; then
  echo "ERROR: '$BLOOD build --help' does not advertise --pgo support." >&2
  exit 1
fi

# Locate llvm-profdata (PATH or macOS xcrun).
LLVM_PROFDATA="${LLVM_PROFDATA:-}"
if [[ -z "$LLVM_PROFDATA" ]]; then
  if command -v llvm-profdata >/dev/null 2>&1; then
    LLVM_PROFDATA="$(command -v llvm-profdata)"
  elif command -v xcrun >/dev/null 2>&1 && xcrun -f llvm-profdata >/dev/null 2>&1; then
    LLVM_PROFDATA="$(xcrun -f llvm-profdata)"
  else
    echo "ERROR: llvm-profdata not found (install LLVM or Xcode Command Line Tools, or set LLVM_PROFDATA)" >&2
    exit 1
  fi
fi

# Resolve paths relative to caller's cwd before changing into ROOT_DIR.
if [[ "$OUT_PATH" != /* ]]; then
  OUT_PATH="$(pwd)/$OUT_PATH"
fi
mkdir -p "$(dirname "$OUT_PATH")"

DEFAULT_CORPUS="${ROOT_DIR}/tests/oracles/.vendor/corpus"
if [[ -z "$CORPUS_DIR" ]]; then
  CORPUS_DIR="$DEFAULT_CORPUS"
elif [[ "$CORPUS_DIR" != /* ]]; then
  CORPUS_DIR="$(pwd)/$CORPUS_DIR"
fi

TMP_DIR="$(mktemp -d "/tmp/bpurs-pgo.XXXXXX")"
cleanup() {
  if [[ "$KEEP_TMP" -eq 0 ]]; then
    rm -rf "$TMP_DIR"
  else
    echo "==> [pgo] Preserved temporary directory: $TMP_DIR"
  fi
}
trap cleanup EXIT

PROF_DIR="${TMP_DIR}/profraw"
TRAIN_OUT="${TMP_DIR}/train-out"
INST_BIN="${TMP_DIR}/bpurs-pgo-gen"
MERGED_PROFDATA="${TMP_DIR}/merged.profdata"
mkdir -p "$PROF_DIR" "$TRAIN_OUT"

file_size_bytes() {
  if stat -f%z "$1" >/dev/null 2>&1; then
    stat -f%z "$1"
  else
    stat -c%s "$1"
  fi
}

format_mib() {
  awk -v b="$1" 'BEGIN { printf "%.2f", b / 1048576.0 }'
}

verify_dynamic_linkage() {
  local bin="$1"
  local os
  os="$(uname -s)"
  echo "==> [pgo] Verifying dynamic linkage ($os)..."
  if [[ "$os" == "Darwin" ]]; then
    local otool_out
    otool_out="$(otool -L "$bin")"
    echo "$otool_out"
    local bad=""
    while IFS= read -r lib; do
      [[ -z "$lib" ]] && continue
      case "$lib" in
        /usr/lib/libSystem.B.dylib) ;;
        *) bad="${bad}${bad:+$'\n'}  $lib" ;;
      esac
    done < <(echo "$otool_out" | tail -n +2 | awk '{print $1}')
    if [[ -n "$bad" ]]; then
      echo "ERROR: Unexpected non-libc dynamic dependencies detected:" >&2
      echo "$bad" >&2
      exit 1
    fi
    echo "==> [pgo] Linkage OK: libc only (/usr/lib/libSystem.B.dylib)"
  elif command -v ldd >/dev/null 2>&1; then
    local ldd_out
    ldd_out="$(ldd "$bin")"
    echo "$ldd_out"
    local bad=""
    while IFS= read -r line; do
      local lib
      lib="$(echo "$line" | awk '{print $1}')"
      [[ -z "$lib" ]] && continue
      case "$lib" in
        linux-vdso.so*|ld-linux*.so*|/lib*/ld-linux*.so*|libc.so*|libm.so*|libpthread.so*|libdl.so*|librt.so*|statically) ;;
        *) bad="${bad}${bad:+$'\n'}  $line" ;;
      esac
    done <<< "$ldd_out"
    if [[ -n "$bad" ]]; then
      echo "ERROR: Unexpected non-libc dynamic dependencies detected:" >&2
      echo "$bad" >&2
      exit 1
    fi
    echo "==> [pgo] Linkage OK: libc only"
  fi
}

cd "$ROOT_DIR"

if [[ "$SKIP_TRANSLATE" -eq 0 ]]; then
  if [[ ! -x "$BLOOD_ML" ]]; then
    echo "ERROR: blood-ml not found (set BLOOD_ML=/path/to/blood-ml or pass --skip-translate)" >&2
    exit 1
  fi
  echo "==> [pgo] 1/5 Running blood-ml check..."
  "$BLOOD_ML" check
else
  echo "==> [pgo] 1/5 Skipping blood-ml check (--skip-translate)"
fi

if [[ ! -d "${CORPUS_DIR}/.spago/p" ]]; then
  if [[ "$CORPUS_DIR" == "$DEFAULT_CORPUS" ]]; then
    echo "==> [pgo] Corpus missing; running tests/oracles/setup.sh..."
    "${ROOT_DIR}/tests/oracles/setup.sh"
  else
    echo "ERROR: Training corpus not found at ${CORPUS_DIR}/.spago/p" >&2
    exit 1
  fi
fi

echo "==> [pgo] 2/5 Building PGO-instrumented bpurs (--opt ${OPT} --lto ${BLOOD_LTO} --pgo generate=...)..."
"$BLOOD" build --release --opt "$OPT" --lto "$BLOOD_LTO" --pgo "generate=${PROF_DIR}" bpurs_cli.main -o "$INST_BIN"

echo "==> [pgo] 3/5 Training instrumented bpurs on 360-module corpus (output in ${TRAIN_OUT})..."
# Note: Blood 0.0.20's `std.sys.Process.exit` bypasses libc `atexit` PGO profile
# flushing, so we enable LLVM continuous profile sync (`%c`) via LLVM_PROFILE_FILE.
CORPUS_GLOBS=( "${CORPUS_DIR}/.spago/p/*/src/**/*.purs" "${CORPUS_DIR}/src/**/*.purs" )

echo "    - Training pass 1/5: --dev --codegen js (360 modules)"
LLVM_PROFILE_FILE="${PROF_DIR}/bpurs-dev-js-%c-%p.profraw" \
  "$INST_BIN" compile -o "${TRAIN_OUT}/dev-js" --codegen js "${CORPUS_GLOBS[@]}" >/dev/null 2>&1

echo "    - Training pass 2/5: --codegen corefn,docs,js,sourcemaps (Spago 4-target, 360 modules)"
LLVM_PROFILE_FILE="${PROF_DIR}/bpurs-spago-%c-%p.profraw" \
  "$INST_BIN" compile -o "${TRAIN_OUT}/spago" --codegen corefn,docs,js,sourcemaps "${CORPUS_GLOBS[@]}" >/dev/null 2>&1

echo "    - Training pass 3/5: Spago 4-target incremental no-op (hot cache/manifest path)"
LLVM_PROFILE_FILE="${PROF_DIR}/bpurs-spago-noop-%c-%p.profraw" \
  "$INST_BIN" compile -o "${TRAIN_OUT}/spago" --codegen corefn,docs,js,sourcemaps "${CORPUS_GLOBS[@]}" >/dev/null 2>&1

echo "    - Training pass 4/5: --release --codegen js (Tier-1 optimizer, 360 modules)"
LLVM_PROFILE_FILE="${PROF_DIR}/bpurs-rel-t1-%c-%p.profraw" \
  "$INST_BIN" compile -o "${TRAIN_OUT}/rel-t1" --release --codegen js "${CORPUS_GLOBS[@]}" >/dev/null 2>&1

echo "    - Training pass 5/5: --release --tier2 --codegen js (Tier-2 optimizer, 360 modules)"
LLVM_PROFILE_FILE="${PROF_DIR}/bpurs-rel-t2-%c-%p.profraw" \
  "$INST_BIN" compile -o "${TRAIN_OUT}/rel-t2" --release --tier2 --codegen js "${CORPUS_GLOBS[@]}" >/dev/null 2>&1

shopt -s nullglob
PROFRAW_FILES=( "${PROF_DIR}"/*.profraw )
shopt -u nullglob
if [[ "${#PROFRAW_FILES[@]}" -eq 0 ]]; then
  echo "ERROR: No .profraw files were generated in ${PROF_DIR}." >&2
  exit 1
fi

echo "==> [pgo] 4/5 Merging ${#PROFRAW_FILES[@]} profile files via ${LLVM_PROFDATA}..."
"$LLVM_PROFDATA" merge -output="$MERGED_PROFDATA" "${PROFRAW_FILES[@]}"
"$LLVM_PROFDATA" show --topn=5 "$MERGED_PROFDATA" | sed 's/^/    /'

echo "==> [pgo] 5/5 Building PGO-optimized bpurs (--opt ${OPT} --lto ${BLOOD_LTO} --pgo use=...)..."
"$BLOOD" build --release --opt "$OPT" --lto "$BLOOD_LTO" --pgo "use=${MERGED_PROFDATA}" bpurs_cli.main -o "$OUT_PATH"

UNSTRIPPED_BYTES="$(file_size_bytes "$OUT_PATH")"
UNSTRIPPED_MIB="$(format_mib "$UNSTRIPPED_BYTES")"

if [[ "$DO_STRIP" -eq 1 ]]; then
  echo "==> [pgo] Stripping symbols..."
  strip "$OUT_PATH" 2>/dev/null || strip "$OUT_PATH"
  if [[ "$(uname -s)" == "Darwin" ]] && command -v codesign >/dev/null 2>&1; then
    codesign -s - --force "$OUT_PATH" >/dev/null 2>&1
  fi
fi

FINAL_BYTES="$(file_size_bytes "$OUT_PATH")"
FINAL_MIB="$(format_mib "$FINAL_BYTES")"

if [[ "$DO_STRIP" -eq 1 ]]; then
  echo "==> [pgo] PGO binary size: ${FINAL_BYTES} bytes (${FINAL_MIB} MiB) stripped [unstripped: ${UNSTRIPPED_BYTES} bytes (${UNSTRIPPED_MIB} MiB)]"
else
  echo "==> [pgo] PGO binary size: ${FINAL_BYTES} bytes (${FINAL_MIB} MiB) unstripped"
fi

verify_dynamic_linkage "$OUT_PATH"

VER="$("$OUT_PATH" --version)"
echo "==> [pgo] Smoke check: $OUT_PATH --version => ${VER}"
if [[ "$VER" != "0.15.17" ]]; then
  echo "ERROR: Unexpected --version output '${VER}' (expected '0.15.17')" >&2
  exit 1
fi
