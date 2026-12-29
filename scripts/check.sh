#!/usr/bin/env bash
# Typecheck and lint the full `bpurs` workspace with stock `blood`.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
export BLOOD="${BLOOD:-/Users/givigelashvili/.blood/bin/blood}"
if [[ ! -x "$BLOOD" ]] && command -v blood >/dev/null 2>&1; then
  BLOOD="$(command -v blood)"
fi

if [[ ! -x "$BLOOD" ]]; then
  echo "ERROR: blood compiler not found (set BLOOD=/path/to/blood)" >&2
  exit 1
fi

cd "$ROOT_DIR"

echo "==> [bpurs] Running blood check..."
t0=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
"$BLOOD" check
t1=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
check_elapsed=$(python3 -c "print(f'{($t1 - $t0):.3f}')")
echo "==> [bpurs] blood check elapsed: ${check_elapsed}s"

echo "==> [bpurs] Running blood lint..."
t2=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
"$BLOOD" lint
t3=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
lint_elapsed=$(python3 -c "print(f'{($t3 - $t2):.3f}')")
echo "==> [bpurs] blood lint elapsed: ${lint_elapsed}s"
