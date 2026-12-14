#!/usr/bin/env bash
# Bite proof for check:guest-pass-revoke. One mutation per case, each in its own scratch
# worktree under $TEMP. The check runs there through q, and its ok/FAIL lines are printed.
#   bash reports/guest-pass-revoke/mutate.sh M3            one mutation
#   bash reports/guest-pass-revoke/mutate.sh all           every mutation, one at a time
#   bash reports/guest-pass-revoke/mutate.sh head          the unmutated tree (must be all ok)
# REV (default HEAD) picks the commit to mutate. The scratch tree is removed afterwards.
set -u
cd "$(git rev-parse --show-toplevel)"
REV=${REV:-HEAD}
TMP=$(cygpath -u "${TEMP:-/tmp}" 2>/dev/null || echo /tmp)

# id | case it must turn red | file | perl substitution (applied once, must change the file)
MUTATIONS=$(cat <<'EOF'
M1|"end line date" pure and in app: the end line loses its date|src/guest-pass.tsx|s/weekday: "short", month: "short", day: "numeric", /weekday: "short", /
M2|"qr closes": the QR panel stays up after Yes, revoke|src/guest-pass.tsx|s/          setView\(\(current\) => \(typeof current === "object" && current\.pass\.passId === passId \? "list" : current\)\);\n//
M3|revoking a different pass keeps the on-screen QR panel open|src/guest-pass.tsx|s/setView\(\(current\) => \(typeof current === "object" && current\.pass\.passId === passId \? "list" : current\)\);/setView("list");/
M4|"cancel keeps": Revoke sends at once with no ask|src/guest-pass.tsx|s/onClick=\{\(\) => \(setError\(""\), setConfirming\(pass\.passId\)\)\}/onClick={() => revoke(pass.passId)}/
M5|offline revoke failure shows the offline line|src/guest-pass.tsx|s/\(caught\) => setError\(words\(caught\)\),/() => {},/
M7|stalled revoke: Yes, revoke waits on api() with no time limit|src/guest-pass.tsx|s/within\(api\("\/api\/bands\/guests\/revoke", \{ bandId, passId \}\), SEND_TIMEOUT_MS\)/api("\/api\/bands\/guests\/revoke", { bandId, passId })/
M6a|none: survived, Cancel stretches to Yes, revoke's 64 px row, so its own 44 px rule never decides its height|src/account.css|s/(\.account-link \{\n  )min-height: 44px;/$1min-height: 24px;/
M6b|none: survived, .band-page button (src/band-library.css:27) still holds both at 48 px|src/guest-pass.tsx|s/className="account-primary" (disabled=\{revoking === pass\.passId\} onClick=\{\(\) => revoke)/$1/; s/className="account-link" (disabled=\{revoking === pass\.passId\} onClick=\{\(\) => setConfirming\(null\)\})/$1/
M6|"qr closes" sweep: Yes, revoke and Cancel below the 44 px tap target|src/guest-pass.tsx src/band-library.css|s/^\.band-page button,\n//m; s/className="account-primary" (disabled=\{revoking === pass\.passId\} onClick=\{\(\) => revoke)/$1/; s/className="account-link" (disabled=\{revoking === pass\.passId\} onClick=\{\(\) => setConfirming\(null\)\})/$1/
EOF
)

prepare() {
  local dir=$1
  [ -e "$dir/node_modules" ] && cmd //c rmdir "$(cygpath -w "$dir/node_modules")"
  git worktree remove --force "$dir" 2>/dev/null
  rmdir "$dir" 2>/dev/null
  git worktree add -q --detach "$dir" "$REV" || return 2
  cmd //c mklink //J "$(cygpath -w "$dir/node_modules")" "$(cygpath -w "$PWD/node_modules")" >/dev/null
}

cleanup() {
  cmd //c rmdir "$(cygpath -w "$1/node_modules")"
  git worktree remove --force "$1"
}

run_check() {
  (cd "$1" && q -l "$2" -- npm run check:guest-pass-revoke) | grep -E '^(ok|FAIL) |exit|log' | cut -c1-220
}

run_one() {
  local line id want file expr dir
  line=$(printf '%s\n' "$MUTATIONS" | grep "^$1|") || { echo "no mutation $1"; return 2; }
  IFS='|' read -r id want file expr <<<"$line"
  dir="$TMP/gpr-$id"
  prepare "$dir" || return 2
  # $file may list several files; the substitutions are applied to each, and every file must change.
  for f in $file; do
    (cd "$dir" && perl -pi -e 's/\r$//' "$f" && perl -0pi -e "$expr" "$f" && git diff --quiet --ignore-cr-at-eol -- "$f") && { echo "$id: substitution did not change $f"; cleanup "$dir"; return 2; }
  done
  echo "== $id must turn red: $want"
  (cd "$dir" && git diff -U0 --ignore-cr-at-eol -- $file | grep '^[-+] ')
  run_check "$dir" "mutate-$id"
  cleanup "$dir"
}

run_head() {
  local dir="$TMP/gpr-head"
  prepare "$dir" || return 2
  echo "== head $(git rev-parse --short "$REV") must be all ok"
  run_check "$dir" "head-$(git rev-parse --short "$REV")"
  cleanup "$dir"
}

case "${1:-all}" in
  all) for id in $(printf '%s\n' "$MUTATIONS" | cut -d'|' -f1); do run_one "$id"; done ;;
  head) run_head ;;
  *) run_one "$1" ;;
esac
