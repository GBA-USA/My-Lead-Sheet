#!/usr/bin/env bash
# R1: the leader's key button and the Chord view switch fit the Live phone header, 2 rows and 116 px at 360 and 390 px. PR #370
# Usage: REGRESSION-CHECK.sh <worktree>. It builds that tree and runs this branch's two checks on it, one after the other.
# Exit 0 only when every case ran and passed. The copied checks are removed on the way out.
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tree="$(cd "$1" && pwd)" || exit 2
cd "$tree" || exit 2
key="scripts/check-r1-$$-key.ts"
chords="scripts/check-r1-$$-chords.ts"
trap 'rm -f "$key" "$chords"' EXIT
cp "$here/scripts/check-key-control-findable.ts" "$key" || exit 2
cp "$here/scripts/check-live-chord-mode-switch.ts" "$chords" || exit 2
npm run build >/dev/null 2>&1 || { echo "FAIL build"; exit 1; }
npx tsc -p worker || { echo "FAIL worker types"; exit 1; }
out="$(ONLY=fit,member,guest,locked node --experimental-strip-types "$key" 2>&1; echo "exit=$?"; ONLY=screens node --experimental-strip-types "$chords" 2>&1; echo "exit=$?")"
echo "$out"
passed="$(grep -c '^ok  ' <<<"$out")"
clean="$(grep -c '^exit=0$' <<<"$out")"
[ "$clean" = 2 ] && [ "$passed" = 10 ] || { echo "FAIL R1: $passed of 10 cases passed"; exit 1; }
echo "ok   R1: 10 of 10 cases passed"
