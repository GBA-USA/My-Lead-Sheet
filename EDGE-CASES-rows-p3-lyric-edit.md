# EDGE-CASES & PATTERN-BUFFER rows for `p3-lyric-edit` (self-check fix pass 1)

> Note for harness / CoS: `C:\Users\guard\cooks\EDGE-CASES.md` and `C:\Users\guard\cooks\state\PATTERN-BUFFER.md` are outside the AGY worktree write boundary (`C:\Users\guard\cooks\wt-mls-p3-lyric-edit`). Paste the rows below into those files.

## Brief Must handle mapping (`EC-01` to `EC-08`)

| EDGE-CASES ID | Requirement in `p3-lyric-edit` brief | Covered by |
|---|---|---|
| `EC-01` | A version edit makes no song record and allocates no song id; `leadSheetsLibraryV2` and server `song.<id>` are byte-equal before and after save/sync. | `check:lyric-edit` `L5`, `L12` |
| `EC-02` | An edit changes no section or line count, so pacing and repeat-section timing stay untouched. | `check:lyric-edit` `L3`, `L9` (500 runs); `check:scroll`, `check:scroll-sync` |
| `EC-03` | Emptying every word on a line keeps the empty line in place; sections are never removed. | `check:lyric-edit` `L3`, `L9` (clear-all mode every 50th iteration) |
| `EC-04` | Offline edits survive reload and sync once online with no duplicate song and no lost words. | `check:lyric-edit` `L12` (offline edit -> save -> reload -> online -> sync); `check:offline` |
| `EC-05` | Drafts are stored per account (`leadSheetsSongDraft.<id>.<owner>`); signing out / switching accounts does not leak drafts. | `check:save-on-exit` (cook 1 account-switch cases; draft shape extended only with optional `chart`) |
| `EC-06` | Windows & Linux path handling (`fileURLToPath`, `path.join`, `process.env.CHROME`, separator-agnostic checks). | `scripts/check-lyric-edit.ts` uses `fileURLToPath` + `join` + `scripts/chrome.ts`; `check:portable` exit `0` |
| `EC-07` | No stray `package.json` edits; only the single `check:lyric-edit` script line added. | `package.json` diff (+1 line `check:lyric-edit` only) |
| `EC-08` | New UI check must pass 3 consecutive runs before locking; no silent retries. | `check:lyric-edit` 3/3 consecutive exit `0` runs (`L1`–`L19`, `G1`–`G3`) |

## New row to append to `C:\Users\guard\cooks\EDGE-CASES.md`

| EC-78 | Quick lyric edit screen cases ran at 360 px only (420 px once for L4's resize trigger) and never asserted single-line rendering for Done or the `Switch to Chords to edit` hint, leaving wide-only layout bugs at 390/768/1024/1280/1440 px and text-wrap regressions untested. | p3-lyric-edit self-check 2026-12-03, P2 CLASS=layout-width at scripts/check-lyric-edit.ts:260. Fix pass 1 added `L19 layout widths (360, 390, 768, 1024, 1280, 1440)` and single-line Range checks in `L15` and `L7`. Proven red by M-width (`@media (min-width: 768px) { .quick-edit-done { height: 32px; min-height: 32px; } }`, caught only by L19 at 768px) and M-oneline (`white-space: normal; max-width: 120px;` on `.quick-edit-hint`, caught by L19 `lineCount: 3` and L7). | `check:lyric-edit` L19 (caret mapping, typing line, Done >= 44x44 on one line, 360/390 keyboard room, and one-line `Switch to Chords to edit` hint across 360, 390, 768, 1024, 1280 and 1440 px), plus one-line assertions in L15 and L7. | Any cook that adds inline sheet controls, buttons, or transient status hints (`src/quick-edit.*`, `src/sheet.tsx`, `scripts/check-lyric-edit.ts`): loop all six REVIEW widths (360, 390, 768, 1024, 1280, 1440) and measure text `Range.getClientRects()` + `scrollWidth <= clientWidth` for every one-line requirement. |

## New line to append to `C:\Users\guard\cooks\state\PATTERN-BUFFER.md`

- 2026-12-03 1:52 AM ET | p3-lyric-edit | flaky-rerun | check:send-song failed once under batch CPU load in run My-Lead-Sheet_p3-lyric-edit_20261203-000615 (exact failing stdout line not retained in .verify-logs/); passed 1/1 on immediate rerun and 2/2 standalone in fix pass 1 (exit 0, 11 ok, 1 skip). Cause: scripts/check-send-song.ts:196-200 runs 5x 600,000-round PBKDF2 passwordPlayer sign-ups + WebAuthn signUp + SW reload waits (8-15s) against local Worker while not on CLAUDE.md's auth-family flock list, so batch CPU contention starves Worker/reload waits. | unencoded:flaky-rerun
