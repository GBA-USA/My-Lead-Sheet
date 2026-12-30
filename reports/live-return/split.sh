#!/usr/bin/env bash
# Runs check:live-return as five independent groups at once, each with its own Worker, browsers and log.
# Every case is in exactly one group, and "no page errors" is in all of them. Exit 1 if any group fails.
# Usage: bash reports/live-return/split.sh <label>
label=${1:-live-return}
npx tsc -p worker || exit 1
groups=("joined:,one-live,strip-closed" "two-live,stage,ended,words" "guest,follower-on,follower-off" "joined-one,leader-away,no-live" "cost,screens")
pids=()
for i in "${!groups[@]}"; do
  ONLY="${groups[$i]},no page" q -l "$label-$i" -- node --experimental-strip-types scripts/check-live-return.ts > "/tmp/live-return-$label-$i.txt" 2>&1 &
  pids+=($!)
  sleep 1
done
rc=0
for pid in "${pids[@]}"; do wait "$pid" || rc=1; done
for i in "${!groups[@]}"; do
  log=$(grep -o 'full log: .*' "/tmp/live-return-$label-$i.txt" | cut -c11-)
  echo "== group $i  $log"
  grep -E '^(ok|FAIL) |^ +the phones|^Error|SyntaxError' "$log" | cut -c1-${WIDE:-330}
done
exit $rc
