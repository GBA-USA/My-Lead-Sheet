#!/usr/bin/env bash
# One picture per screen: the top 150 px of its shots at five widths, day over stage.
# Usage: bash reports/live-return/sheet.sh <shots folder> <out folder>   (Windows paths, headless Edge)
in=$1 out=$2 height=${HEIGHT:-150}
mkdir -p "$out"
one() {
  local page; page="$(cygpath -m "$(mktemp -d)")/sheet.html"
  { echo "<body style='margin:8px;background:#777;font:12px sans-serif;color:#fff'>"
    for theme in day stage; do for width in 360 390 768 1024 1280; do
      echo "<div style='display:inline-block;margin:4px;vertical-align:top'>$1 $width $theme<div style='width:${width}px;height:${height}px;background:url(\"file:///$in/$1-$width-$theme.png\") top left no-repeat'></div></div>"
    done; done; } > "$page"
  "${CHROME:-C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}" --headless=new --user-data-dir="${page%/*}/profile" --hide-scrollbars --window-size=1320,$((height * 8 + 340)) --screenshot="$out/$1.png" "file:///$page" > /dev/null 2>&1
}
for name in songs song song-folded messages guest guest-gig band gig other-gig; do one "$name" & done
wait
ls "$out"
