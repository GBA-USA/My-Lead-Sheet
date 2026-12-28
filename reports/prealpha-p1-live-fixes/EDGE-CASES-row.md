# Proposed EDGE-CASES.md row for prealpha-p1-live-fixes

EDGE-CASES.md is outside this cook's path jail. Paste this after the last row. On Dec 28 2026 the highest id in the file and the pending row files was EC-267. Check again before pasting.

| ID | Edge case | Where found | How it is tested | Applies to |
|---|---|---|---|---|
| EC-268 | A phone can leave a live session by joining another, and a leader who does so strands the players. The same session can also be left by nobody ending it: the phones called it over after 8 hours while the server still said `live`, so it was offered for good. A rule the phones apply to a stored state must be applied by the server when it reads that state. | prealpha-final-review findings 1 and 2 | check:live-choice `second-setlist`, `player-switches`, `same-session`, `end-fails`, `slow-end`; check:live-banner `nearly-idle`, `idle-not-offered`, `idle-while-shown`; check:live-session-server `idle-ends-on-read` | any cook that adds a way into or out of a live session, or reads `gigs.status` |
