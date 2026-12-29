#!/usr/bin/env bash
# Run stock Blood check and Blood test suites (default, --asan, --ubsan)
# across all workspace members.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
export BLOOD="${BLOOD:-/Users/givigelashvili/.blood/bin/blood}"
if [[ ! -x "$BLOOD" ]] && command -v blood >/dev/null 2>&1; then
  BLOOD="$(command -v blood)"
fi
RUN_SANITIZERS="${RUN_SANITIZERS:-1}"

if [[ ! -x "$BLOOD" ]]; then
  echo "ERROR: blood compiler not found (set BLOOD=/path/to/blood)" >&2
  exit 1
fi

cd "$ROOT_DIR"

echo "==> [bpurs] 1/4 blood check..."
t0=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
"$BLOOD" check
t1=$(python3 -c 'import time; print(f"{time.perf_counter():.6f}")')
echo "==> [bpurs] blood check elapsed: $(python3 -c "print(f'{($t1 - $t0):.3f}')")s"

echo "==> [bpurs] 2/4 blood test (default)..."
"$BLOOD" test "$@"

if [ "$RUN_SANITIZERS" = "1" ]; then
  echo "==> [bpurs] 3/4 blood test --asan..."
  "$BLOOD" test --asan "$@"

  echo "==> [bpurs] 4/4 blood test --ubsan..."
  "$BLOOD" test --ubsan "$@"
fi

echo "==> [bpurs] All workspace checks and tests passed."
