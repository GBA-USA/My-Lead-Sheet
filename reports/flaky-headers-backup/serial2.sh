#!/usr/bin/env bash
# serial2.sh <tag> <check> <n>: runs `npm run <check>` n times one after another through q,
# appends "<tag> <check> run <i> exit=<q's exit code> secs=<s> log=<path>" plus FAIL/error lines to results-<tag>.txt.
tag="$1"; check="$2"; n="$3"
cd /c/Users/order/cooks/wt-mls-flaky-headers-backup || exit 2
out=".verify-logs/flaky/results-$tag.txt"
for i in $(seq 1 "$n"); do
  start=$(node -p 'Date.now()')
  q -l "$tag-$i" -- npm run "$check" > ".verify-logs/flaky/q-$tag-$i.txt" 2>&1
  code=$?
  end=$(node -p 'Date.now()')
  log=$(sed -n 's/.*full log: \(.*\)$/\1/p' ".verify-logs/flaky/q-$tag-$i.txt" | head -1)
  echo "$tag $check run $i exit=$code secs=$(( (end - start) / 1000 )) log=$log" >> "$out"
  grep -n '^FAIL\|Error\|ENOTEMPTY\|EPERM\|EBUSY\|timed out' "$log" | head -8 | sed 's/^/    /' >> "$out"
done
echo "done $tag $check" >> "$out"
