#!/usr/bin/env bash
# Runs one command N times in a row in a given tree, each run through q with its own log. Prints one line per run.
# Usage: bash reports/live-return/rerun.sh <label> <tree> <times> <command...>
label=$1 tree=$2 times=$3; shift 3
cd "$tree" || exit 2
bad=0
for i in $(seq "$times"); do
  out=$(q -l "$label-$i" -- "$@"); rc=$?
  [ $rc = 0 ] || bad=1
  echo "$label run $i: exit=$rc $(grep -o 'full log: .*' <<<"$out" | sed 's/^full log: //;s#.*/##')"
  grep -E '^[0-9]+:FAIL' <<<"$out"
done
exit $bad
