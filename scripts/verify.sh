#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/.." || exit 1
OUT=${VERIFY_LOG_DIR:-.verify-logs}
mkdir -p "$OUT"
AUTH_FAMILY=" check:auth check:account check:google check:password check:email-auth check:email-reset check:email-screens check:backup "
AUTH_LOCK=/tmp/mls-auth-checks.lock
CHECK_TIMEOUT=${VERIFY_CHECK_TIMEOUT:-1200}

if [ $# -gt 0 ]; then names=("$@"); else
  mapfile -t names < <(node -e 'for (const k of Object.keys(require("./package.json").scripts)) if (k.startsWith("check:")) console.log(k)')
fi

: > "$OUT/summary.tsv"
row() { printf '%s\t%s\t%ss\t%s\n' "$1" "$2" "$3" "$4" | tee -a "$OUT/summary.tsv"; }

start=$(date +%s)
npm run --silent build > "$OUT/build.log" 2>&1 < /dev/null
code=$?
row build "$code" "$(( $(date +%s) - start ))" 1
if [ "$code" -ne 0 ]; then
  tail -n 30 "$OUT/build.log"
  echo "verify: build failed, see $OUT/build.log"
  exit 1
fi

# Watch-only lint and format report on a full run: one summary row, never a failure (VERIFY_LINT=0 turns it off).
if [ $# -eq 0 ] && [ "${VERIFY_LINT:-1}" != 0 ]; then
  start=$(date +%s)
  lint_out=$(timeout -k 10 300 npm run --silent lint:report 2>&1 < /dev/null)
  code=$?
  row lint "$code" "$(( $(date +%s) - start ))" 1
  grep -m1 '^lint: ' <<< "$lint_out" || echo "lint: tool error (lint:report exited $code, see $OUT/lint.log)"
fi

run_check() {
  local name=$1 log=$2 lock=()
  [[ "$AUTH_FAMILY" == *" $name "* ]] && lock=(flock "$AUTH_LOCK")
  "${lock[@]}" timeout -k 10 "$CHECK_TIMEOUT" npm run --silent "$name" > "$log" 2>&1 < /dev/null
}

# Each check runs once: a failure is final. The one exception is check:band-song-open, which failed and then passed on the
# same commit before #355 (Deep verify 52527997343 and 52654865793). It gets one visible retry after a normal failure (exit 1);
# timeouts are not retried, and a second failure fails the run. Do not add other checks here without the same proof.
failed=()
for name in "${names[@]}"; do
  log="$OUT/${name#check:}.log"
  start=$(date +%s)
  run_check "$name" "$log"
  code=$?
  attempts=1
  if [ "$name" = "check:band-song-open" ] && [ "$code" -eq 1 ]; then
    first="$OUT/${name#check:}.first-attempt.log"
    cp "$log" "$first"
    echo "verify: RETRY $name failed on attempt 1 (exit $code); retrying once because it is a known flake. First attempt:"
    cat "$first"
    if [ "${GITHUB_ACTIONS:-}" = true ]; then
      echo "::warning::$name failed on attempt 1 and is being retried once (known flake)"
    fi
    run_check "$name" "$log"
    code=$?
    attempts=2
    if [ "$code" -eq 0 ]; then
      echo "verify: RETRY $name passed on attempt 2 (the first attempt failed; logged here so the flake stays visible)"
    else
      echo "verify: RETRY $name failed again on attempt 2 (exit $code)"
    fi
    { echo "----- attempt 1 -----"; cat "$first"; echo "----- attempt 2 -----"; cat "$log"; } > "$log.combined"
    mv "$log.combined" "$log"
    rm -f "$first"
  fi
  row "$name" "$code" "$(( $(date +%s) - start ))" "$attempts"
  [ "$code" -eq 0 ] || failed+=("$name")
done

if [ ${#failed[@]} -gt 0 ]; then
  echo "verify: ${#failed[@]} of ${#names[@]} checks failed: ${failed[*]}"
  echo "verify: logs in $OUT (<name>.log)"
  exit 1
fi
echo "verify: build and all ${#names[@]} checks passed"
