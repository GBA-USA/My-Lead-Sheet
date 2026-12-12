#!/usr/bin/env bash
# Fix pass 1 proof runs, one after another (each starts a Worker and Edge).
# usage: fix1-proof.sh <scratch tree at 67b762b, with zz-new.ts, zz-old-meslow.ts, zz-new-meslow.ts in scripts/>
# Writes one q line per run to reports/flaky-settings-panel/logs/fix1-summary.txt.
set -u
S="$1"
WT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$WT/reports/flaky-settings-panel/logs/fix1-summary.txt"
: > "$OUT"
run() { # label dir command...
  local label="$1" dir="$2"; shift 2
  (cd "$dir" && q -l "$label" -- "$@") | grep '^q: ' >> "$OUT"
}
grep -c 'acted' "$S/src/account.tsx" | sed 's/^/scratch src acted lines: /' >> "$OUT"
run fix1-old-src-new-check "$S" node --experimental-strip-types scripts/zz-new.ts
run fix1-old-src-old-check-meslow "$S" node --experimental-strip-types scripts/zz-old-meslow.ts
run fix1-old-src-new-check-meslow "$S" node --experimental-strip-types scripts/zz-new-meslow.ts
node "$WT/reports/flaky-settings-panel/meslow-p9.mjs" "$WT/scripts/check-settings-panel.ts" "$WT/scripts/zz-fix1-meslow.ts" >> "$OUT"
run fix1-head-meslow "$WT" node --experimental-strip-types scripts/zz-fix1-meslow.ts
rm -f "$WT/scripts/zz-fix1-meslow.ts"
for name in settings-panel account account-delete account-library ux-passkey-msg-fix ux-shell-settings p5-cleanup; do
  run "fix1-check_$name" "$WT" npm run "check:$name"
done
echo "done" >> "$OUT"
