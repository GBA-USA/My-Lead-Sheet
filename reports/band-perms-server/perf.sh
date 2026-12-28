#!/bin/bash
# Alternate base and head, one at a time, then three full head runs gated on the base median.
root=$PWD; b=(); h=()
med(){ printf '%s\n' "$@" | sort -n | awk '{a[NR]=$1} END{print NR%2?a[(NR+1)/2]:(a[NR/2]+a[NR/2+1])/2}'; }
one(){ (cd "$1" && BDT_ONLY='^perf' node --experimental-strip-types scripts/check-band-db-truth.ts); }
for i in 1 2 3 4; do
  # swap the order each round so drift does not favour one side
  if (( i % 2 )); then order="base head"; else order="head base"; fi
  for side in $order; do
    dir=$root; [ $side = base ] && dir=$root/.verify-logs/bdt/base
    out=$(one "$dir" 2>&1); rc=$?
    line=$(grep 'perf library read' <<<"$out"); m=$(sed -E 's/.*median ([0-9.]+).*/\1/' <<<"$line")
    echo "round $i $side rc=$rc $line"
    [ $side = base ] && { b+=("$m"); [ -n "$m" ] || echo "$out" | tail -15; } || h+=("$m")
  done
done
B=$(med "${b[@]}"); H=$(med "${h[@]}")
echo "base median of medians $B ms, head $H ms, ratio $(awk "BEGIN{printf \"%.3f\", $H/$B}")"
fail=0
for i in 1 2 3; do BDT_PERF_BASE_MS=$B npm run -s check:band-db-truth; rc=$?; echo "full head run $i rc=$rc"; [ $rc = 0 ] || fail=1; done
exit $fail
