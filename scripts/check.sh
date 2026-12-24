#!/usr/bin/env bash
# Translate all blood-ml workspace sources into generated/*.blood, measure translation timing,
# and typecheck the full workspace with stock `blood`.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BLOOD_ML="${BLOOD_ML:-/Users/givigelashvili/Development/mlblood/blood-ml}"
export BLOOD="${BLOOD:-/Users/givigelashvili/.blood/bin/blood}"

cd "$ROOT_DIR"

echo "==> [bpurs] Running blood-ml check (workspace translation + Blood check)..."
t0=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
"$BLOOD_ML" check
t1=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
elapsed=$(python3 -c "print(f'{($t1 - $t0):.3f}')")
echo "==> [bpurs] blood-ml check elapsed: ${elapsed}s"

echo "==> [bpurs] Verifying stock blood check on generated sources..."
t2=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
"$BLOOD" check
t3=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
blood_elapsed=$(python3 -c "print(f'{($t3 - $t2):.3f}')")
echo "==> [bpurs] stock blood check elapsed: ${blood_elapsed}s"
