#!/usr/bin/env bash
# Bite proof for check:setlist-tap-guard. One mutation per case, each in its own scratch
# worktree under $TEMP, then the check runs there through q and its ok/FAIL lines are printed.
#   bash reports/setlist-tap-guard/mutate.sh M3            one mutation
#   bash reports/setlist-tap-guard/mutate.sh all           every mutation, one at a time
# REV (default HEAD) picks the commit to mutate. The scratch tree is removed afterwards.
set -u
cd "$(git rev-parse --show-toplevel)"
REV=${REV:-HEAD}
TMP=$(cygpath -u "${TEMP:-/tmp}" 2>/dev/null || echo /tmp)

# id | case it must turn red | file | perl substitution (applied once, must change the file)
MUTATIONS=$(cat <<'EOF'
M1|happy: Save makes one setlist and Add adds picked songs once|src/setlist-builder.tsx|s/const id = addOwnSetlist\(\{ name: res\.name, songIds: \[\] \}\);/addOwnSetlist({ name: res.name, songIds: [] }); const id = addOwnSetlist({ name: res.name, songIds: [] });/
M2|double and triple tap (signed out and signed in)|src/setlist-builder.css|s/\.setlist-builder-footer-end \{\n  display: flex;/.setlist-builder-footer-end {\n  display: contents;/
M3|double and triple tap: synchronous double Save creates one setlist|src/setlist-builder.tsx|s/    if \(creatingRef\.current\) return;\n//
M4|none expected: neutrality proof, drops the addingRef reset after a successful Add (the state before fix pass 1)|src/setlist-builder.tsx|s/(    setView\("songs"\);\n)    addingRef\.current = false;\n(  \};\n\n  const openShare)/$1$2/
M5|real delete: Delete setlist then Yes, delete removes the setlist|src/setlist-builder.tsx|s/(setError\(""\);\n\s*)setView\("delete"\);/$1confirmDelete();/
M6|real delete: synchronous double Yes, delete removes one setlist with no error|src/setlist-builder.tsx|s/removeOwnSetlist\(setlist\.id\)\) \{/removeOwnSetlist(setlist.id) || Math.random() < 2) {/
M7|full phone: a refused Save shows the words and the next Save makes one setlist|src/setlist-builder.tsx|s/(    if \(id === null\) \{\n)      creatingRef\.current = false;\n/$1/
EOF
)

run_one() {
  local line id want file expr dir
  line=$(printf '%s\n' "$MUTATIONS" | grep "^$1|") || { echo "no mutation $1"; return 2; }
  IFS='|' read -r id want file expr <<<"$line"
  dir="$TMP/stg-$id"
  [ -e "$dir/node_modules" ] && cmd //c rmdir "$(cygpath -w "$dir/node_modules")"
  git worktree remove --force "$dir" 2>/dev/null
  rmdir "$dir" 2>/dev/null
  git worktree add -q --detach "$dir" "$REV" || return 2
  cmd //c mklink //J "$(cygpath -w "$dir/node_modules")" "$(cygpath -w "$PWD/node_modules")" >/dev/null
  (cd "$dir" && perl -pi -e 's/\r$//' "$file" && perl -0pi -e "$expr" "$file" && git diff --quiet -- "$file") && { echo "$id: substitution did not change $file"; cmd //c rmdir "$(cygpath -w "$dir/node_modules")"; git worktree remove --force "$dir"; return 2; }
  echo "== $id must turn red: $want"
  (cd "$dir" && git diff -U0 -- "$file" | grep '^[-+] ')
  (cd "$dir" && q -l "mutate-$id" -- npm run check:setlist-tap-guard) | grep -E '^(ok|FAIL) |exit|log' | cut -c1-220
  cmd //c rmdir "$(cygpath -w "$dir/node_modules")"
  git worktree remove --force "$dir"
}

if [ "${1:-all}" = all ]; then
  for id in $(printf '%s\n' "$MUTATIONS" | cut -d'|' -f1); do run_one "$id"; done
else
  run_one "$1"
fi
