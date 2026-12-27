# Proposed EDGE-CASES.md row for backup-periodic-pull

From the backup-periodic-pull cook (cook/backup-periodic-pull, PR #306, fix round ae254f18, Dec 26 2026). Added by CoS because the round-2 verify (8c494063) found the fix round owed this row (P2 paperwork). EDGE-CASES.md ended at EC-260 and no report on any origin branch claimed EC-261 when written. Grep the id before pasting.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-261 | A timer that used to stay quiet starts calling the server, so an idle open phone now shows a failure with no signal or on a 5xx. The failed tick must say so, leave local data alone, keep the player signed in, and the next tick must pull again with no reload. | PR #306 `backup-periodic-pull` laptop verify at f0bb70ec (P2, no test for a tick that cannot reach the server); src/App.tsx backup timer | check:backup-periodic-pull "no signal" and "server 503" | A cook adds or changes a timer or background call to the server |
