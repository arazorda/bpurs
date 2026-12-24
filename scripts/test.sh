#!/usr/bin/env bash
# Run blood-ml translation, Blood check, and Blood test suites (default, --asan, --ubsan)
# across all workspace members.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BLOOD_ML="${BLOOD_ML:-/Users/givigelashvili/Development/mlblood/blood-ml}"
export BLOOD="${BLOOD:-/Users/givigelashvili/.blood/bin/blood}"
RUN_SANITIZERS="${RUN_SANITIZERS:-1}"

cd "$ROOT_DIR"

echo "==> [bpurs] 1/4 blood-ml check (workspace translation + check)..."
t0=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
"$BLOOD_ML" check
t1=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
echo "==> [bpurs] blood-ml check elapsed: $(python3 -c "print(f'{($t1 - $t0):.3f}')")s"

echo "==> [bpurs] 2/4 blood test (default)..."
"$BLOOD" test "$@"

if [ "$RUN_SANITIZERS" = "1" ]; then
  echo "==> [bpurs] 3/4 blood test --asan..."
  "$BLOOD" test --asan "$@"

  echo "==> [bpurs] 4/4 blood test --ubsan..."
  "$BLOOD" test --ubsan "$@"
fi

echo "==> [bpurs] All workspace checks and tests passed."
