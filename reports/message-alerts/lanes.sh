#!/usr/bin/env bash
# Runs a list of independent jobs, LANES at once (default 4), each through q with its own log. One line per job.
# Usage: bash reports/message-alerts/lanes.sh < jobs    where a job line is: label|tree|command
export HERE=$PWD
one() {
  IFS='|' read -r label tree cmd <<<"$1"
  cd "$HERE" && cd "$tree" || exit 1
  t=$SECONDS
  out=$(q -l "$label" -- bash -c "$cmd" < /dev/null); rc=$?
  log=$(grep -m1 -o 'full log: .*' <<<"$out" | cut -c11-)
  printf '%s exit=%s %ss ok=%s FAIL=%s %s\n%s\n' "$label" "$rc" "$((SECONDS - t))" "$(grep -c '^ok' "$log")" "$(grep -c '^FAIL' "$log")" "$(basename "$log")" "$(grep '^FAIL' "$log" | cut -c1-${WIDE:-260})" | sed '/^$/d'
  [ "$rc" = 0 ]
}
export -f one
tr -d '\r' | grep '|' | xargs -d '\n' -P "${LANES:-4}" -I{} bash -c 'one "$1"' _ {}
