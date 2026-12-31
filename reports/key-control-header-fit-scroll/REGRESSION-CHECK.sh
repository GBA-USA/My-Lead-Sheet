#!/usr/bin/env bash
# R1: check:gig-corners H8 failed in Deep verify 52881898646 (1.340 after the hand-off, 1.372 after the take-over, 1.2 wanted). PR #370
# Usage: REGRESSION-CHECK.sh <worktree>. It runs this branch's H8 and its two key line cases on that tree, one after the other.
# Exit 0 only when every case ran and passed. The copied checks are removed on the way out.
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tree="$(cd "$1" && pwd)" || exit 2
cd "$tree" || exit 2
corners="scripts/check-r1-$$-corners.ts"
key="scripts/check-r1-$$-key.ts"
trap 'rm -f "$corners" "$key"' EXIT
cp "$here/scripts/check-gig-corners.ts" "$corners" || exit 2
cp "$here/scripts/check-key-control-findable.ts" "$key" || exit 2
npx tsc -p worker || { echo "FAIL worker types"; exit 1; }
out="$(CHECK_GIG_CORNERS_ONLY=H8 node --experimental-strip-types "$corners" 2>&1; echo "exit=$?"; ONLY=steady,no-blank-line node --experimental-strip-types "$key" 2>&1; echo "exit=$?")"
echo "$out"
passed="$(grep -cE '^ok +(H8|steady|no-blank-line)' <<<"$out")"
clean="$(grep -c '^exit=0$' <<<"$out")"
[ "$clean" = 2 ] && [ "$passed" = 3 ] || { echo "FAIL R1: $passed of 3 cases passed"; exit 1; }
echo "ok   R1: 3 of 3 cases passed"
