#!/bin/bash
# s2: check:mirror on base src vs head src, interleaved in this worktree.
# Base = origin/mls-int-20261113's src/band-page.tsx and src/plan-gig.tsx (gig-setlist-pick.tsx then has no importer).
# Always restores both files from HEAD.
cd /c/Users/order/cooks/wt-mls-import-setlist || exit 2
BASE=origin/mls-int-20261113
FILES="src/band-page.tsx src/plan-gig.tsx"
restore() { git checkout HEAD -- $FILES; }
trap restore EXIT
for round in 1 2 3; do
  git checkout $BASE -- $FILES
  q -l "s2-ab-base$round-mirror" -- npm run check:mirror
  restore
  q -l "s2-ab-head$round-mirror" -- npm run check:mirror
done
restore
git status --porcelain --untracked-files=no
echo "interleave done"
