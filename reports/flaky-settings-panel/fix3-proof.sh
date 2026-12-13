#!/usr/bin/env bash
# Fix pass 3 proof runs, one after another (each starts a Worker and Edge), at the committed head.
# usage: fix3-proof.sh   (from anywhere; works on the worktree that holds it, which must be clean)
# Writes logs/fix3-summary.txt, logs/fix3-*.log (copies of the q logs) and ASSERT-DIFF.txt.
set -u
WT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="$WT/reports/flaky-settings-panel"
OUT="$DIR/logs/fix3-summary.txt"
BASE=a289035
cd "$WT"
[ -z "$(git status --porcelain -- src scripts)" ] || { echo "src/ or scripts/ has changes; commit first" >&2; exit 2; }
HEAD_SHA="$(git rev-parse --short HEAD)"
: > "$OUT"
echo "head $HEAD_SHA, started $(date +%H:%M:%S)" >> "$OUT"

run() { # label command...
  local label="$1"; shift
  local line log
  line="$(q -l "$label" -- "$@" | grep '^q: ')"
  log="$(printf '%s' "$line" | sed -n 's/.*full log: //p')"
  [ -n "$log" ] && cp "$log" "$DIR/logs/$label.log"
  local f="$DIR/logs/$label.log"
  echo "$(date +%H:%M:%S) | $line | P24 ok=$(grep -c '^ok   P24 ' "$f") P22 ok=$(grep -c '^ok   P22 ' "$f") P23 ok=$(grep -c '^ok   P23 ' "$f") P9 ok=$(grep -c '^ok   P9 ' "$f") P3-signed-in ok=$(grep -c '^ok   P3 nothing lost (signed in)' "$f") P11-signed-in ok=$(grep -c '^ok   P11 sizes (signed in)' "$f") FAIL lines=$(grep -c '^FAIL' "$f")" >> "$OUT"
}

for n in 1 2 3 4 5 6 7 8; do run "fix3-run8-$n" npm run check:settings-panel; done

# Mutant: the opening reply error path (401) no longer checks accountSet; the success gate stays. P24 must go red.
restore() { git checkout -- src/account.tsx; }
trap restore EXIT
echo "mutant no-error-gate: $(node "$DIR/mut-error-gate.mjs" src/account.tsx) (head has 5, so 3 means the mutant applied)" >> "$OUT"
run fix3-mut-no-error-gate npm run check:settings-panel
restore

# Base src: src/account.tsx from $BASE (no gates at all) under the new check. P24 (and P22) must go red.
git show "$BASE:src/account.tsx" > src/account.tsx
echo "base-src: src/account.tsx from $BASE, accountSet reads: $(grep -c accountSet src/account.tsx)" >> "$OUT"
run fix3-base-src-new-check npm run check:settings-panel
restore
trap - EXIT

# ASSERT-DIFF for scripts/check-settings-panel.ts, base vs this head.
F=scripts/check-settings-panel.ts
pick() { grep -E 'assert\.|until\(|throw new Error|\b[0-9]{3,5}\b' | sed 's/^[[:space:]]*//' | sort; }
git show "$BASE:$F" | pick > "$TEMP/ad-base.txt"
git show "HEAD:$F" | pick > "$TEMP/ad-head.txt"
{
  echo "ASSERT-DIFF for $F: origin/mls-int-20261113 ($BASE) vs $HEAD_SHA (fix pass 3)"
  echo "Made $(date -u +%Y-%m-%dT%H:%MZ) by reports/flaky-settings-panel/fix3-proof.sh. Method: every line that asserts, waits (until), throws, or carries a 3-5 digit number, indent trimmed, sorted; comm of base vs head."
  echo
  echo "A. Lines at base that are not at head, byte for byte:"
  comm -23 "$TEMP/ad-base.txt" "$TEMP/ad-head.txt" | sed 's/^/   - /'
  echo
  echo "B. Lines new at head:"
  comm -13 "$TEMP/ad-base.txt" "$TEMP/ad-head.txt" | sed 's/^/   + /'
  echo
  b=$(git show "$BASE:$F" | grep -c 'assert\.'); h=$(git show "HEAD:$F" | grep -c 'assert\.')
  gone=$(git show "$BASE:$F" | grep 'assert\.' | sed 's/^[[:space:]]*//' | sort | comm -23 - <(git show "HEAD:$F" | grep 'assert\.' | sed 's/^[[:space:]]*//' | sort) | wc -l)
  echo "C. assert.* lines: base $b, head $h; base assert lines missing at head: $gone"
  echo "   check( cases: base $(git show "$BASE:$F" | grep -c 'await check("'), head $(git show "HEAD:$F" | grep -c 'await check("')"
  echo "   retry or skip words: base $(git show "$BASE:$F" | grep -ci 'retry\|skip'), head $(git show "HEAD:$F" | grep -ci 'retry\|skip')"
  echo
  echo "D. git diff -w $BASE HEAD -- $F"
  git diff -w "$BASE" HEAD -- "$F"
} > "$DIR/ASSERT-DIFF.txt"
rm -f "$TEMP/ad-base.txt" "$TEMP/ad-head.txt"
echo "done $(date +%H:%M:%S), tree: $(git status --porcelain -- src scripts | wc -l) changed files in src/ scripts/" >> "$OUT"
