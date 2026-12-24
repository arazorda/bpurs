#!/usr/bin/env bash
# Clean release builder for `bpurs` (`bpurs_cli.main`).
#
# Usage:
#   ./scripts/build_release.sh [OPTIONS]
#
# Options:
#   --opt <3|z>            Optimization level (also accepts 0|1|2|s; default: 3)
#   --lto <full|thin|none> Link-time optimization mode (default: none)
#   --strip                Strip symbols after linking (default: on)
#   --no-strip             Keep debug/local symbols unstripped
#   -o, --output <path>    Output binary path (default: ./bpurs)
#   --skip-translate       Skip `blood-ml check` workspace translation
#   -h, --help             Show this help message
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BLOOD_ML="${BLOOD_ML:-/Users/givigelashvili/Development/mlblood/blood-ml}"
if [[ ! -x "$BLOOD_ML" ]] && command -v blood-ml >/dev/null 2>&1; then
  BLOOD_ML="$(command -v blood-ml)"
fi
export BLOOD="${BLOOD:-/Users/givigelashvili/.blood/bin/blood}"
if [[ ! -x "$BLOOD" ]] && command -v blood >/dev/null 2>&1; then
  BLOOD="$(command -v blood)"
fi

OPT="3"
LTO="none"
DO_STRIP=1
OUT_PATH="./bpurs"
SKIP_TRANSLATE=0

usage() {
  sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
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

# Resolve output path relative to caller's cwd before changing into ROOT_DIR.
if [[ "$OUT_PATH" != /* ]]; then
  OUT_PATH="$(pwd)/$OUT_PATH"
fi
mkdir -p "$(dirname "$OUT_PATH")"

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
  echo "==> [bpurs] Verifying dynamic linkage ($os)..."
  if [[ "$os" == "Darwin" ]]; then
    local otool_out
    otool_out="$(otool -L "$bin")"
    echo "$otool_out"
    local bad=""
    while IFS= read -r lib; do
      [[ -z "$lib" ]] && continue
      case "$lib" in
        /usr/lib/libSystem.B.dylib) ;;
        *)
          bad="${bad}${bad:+$'\n'}  $lib"
          ;;
      esac
    done < <(echo "$otool_out" | tail -n +2 | awk '{print $1}')
    if [[ -n "$bad" ]]; then
      echo "ERROR: Unexpected non-libc dynamic dependencies detected:" >&2
      echo "$bad" >&2
      exit 1
    fi
    echo "==> [bpurs] Linkage OK: libc only (/usr/lib/libSystem.B.dylib)"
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
        *)
          bad="${bad}${bad:+$'\n'}  $line"
          ;;
      esac
    done <<< "$ldd_out"
    if [[ -n "$bad" ]]; then
      echo "ERROR: Unexpected non-libc dynamic dependencies detected:" >&2
      echo "$bad" >&2
      exit 1
    fi
    echo "==> [bpurs] Linkage OK: libc only"
  else
    echo "WARNING: Neither otool nor ldd found; skipping dynamic linkage check." >&2
  fi
}

cd "$ROOT_DIR"

if [[ "$SKIP_TRANSLATE" -eq 0 ]]; then
  if [[ ! -x "$BLOOD_ML" ]]; then
    echo "ERROR: blood-ml not found (set BLOOD_ML=/path/to/blood-ml or pass --skip-translate)" >&2
    exit 1
  fi
  echo "==> [bpurs] Running blood-ml check..."
  "$BLOOD_ML" check
fi

echo "==> [bpurs] Building bpurs_cli.main (--release --opt ${OPT} --lto ${BLOOD_LTO})..."
"$BLOOD" build --release --opt "$OPT" --lto "$BLOOD_LTO" bpurs_cli.main -o "$OUT_PATH"

UNSTRIPPED_BYTES="$(file_size_bytes "$OUT_PATH")"
UNSTRIPPED_MIB="$(format_mib "$UNSTRIPPED_BYTES")"

if [[ "$DO_STRIP" -eq 1 ]]; then
  echo "==> [bpurs] Stripping symbols..."
  strip "$OUT_PATH" 2>/dev/null || strip "$OUT_PATH"
  if [[ "$(uname -s)" == "Darwin" ]] && command -v codesign >/dev/null 2>&1; then
    # Stripping invalidates Mach-O ad-hoc signatures on Apple Silicon; re-sign ad-hoc.
    codesign -s - --force "$OUT_PATH" >/dev/null 2>&1
  fi
fi

FINAL_BYTES="$(file_size_bytes "$OUT_PATH")"
FINAL_MIB="$(format_mib "$FINAL_BYTES")"

if [[ "$DO_STRIP" -eq 1 ]]; then
  echo "==> [bpurs] Binary size: ${FINAL_BYTES} bytes (${FINAL_MIB} MiB) stripped [unstripped: ${UNSTRIPPED_BYTES} bytes (${UNSTRIPPED_MIB} MiB)]"
else
  echo "==> [bpurs] Binary size: ${FINAL_BYTES} bytes (${FINAL_MIB} MiB) unstripped"
fi

verify_dynamic_linkage "$OUT_PATH"

VER="$("$OUT_PATH" --version)"
echo "==> [bpurs] Smoke check: $OUT_PATH --version => ${VER}"
if [[ "$VER" != "0.15.17" ]]; then
  echo "ERROR: Unexpected --version output '${VER}' (expected '0.15.17')" >&2
  exit 1
fi
