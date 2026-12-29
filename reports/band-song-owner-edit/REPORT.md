# REPORT band-song-owner-edit, 2026-12-29

Goal: the player who shared a band song edits its chart from the song screen, and the save is the band's row. Every other member, the band's creator included, only reads it.

Branch `cook/band-song-owner-edit`, base `710aa8eb`. Not pushed, not merged, not deployed. The merge waits for the operator's review.

## What changes for players

- More has **Edit** on a band song for the player who shared it. It works on the song page and in Live.
- Save changes the band's row. My Songs does not change. A member's phone shows the change when it comes back into view.
- If a second phone saved first, the editor keeps the player's text, shows the latest chart, and offers **Replace with mine**.
- With no answer from the server, Save reads **Try again**. A save that landed unseen is not saved twice.
- After a sign-out in the middle of an edit, Save says to sign in. The text is still there after sign-in.

## How it works

- `src/band-play.tsx` hands out `edit` only when the server's row has `canEdit`. It also reads the band again when the phone comes back into view.
- `src/band-song-save.ts` (new) sends the save and decides what the reply means. `outcomeOf` is a pure function. The file loads with the lazy editor.
- `src/song-editor.tsx` edits the band's own chart, without the player's own tempo over it. It holds the row it opened on.
- `src/App.tsx` passes the pieces through. It has 422 lines, the same as the base. Its longest line is under 372 characters.
- `src/song-editor-loader.tsx` needed no change.

## Red runs, and what each one was

Another cook ran browser checks on this laptop during this session, and the CPU read 90 to 100%.

- `check:metronome-start` was red three times on head and then green (exit 0). The three reds were page-load timeouts: "the sign-in wall on a new phone" twice and "the reload" once. The untouched base, run at the same time as the third, was red with both of the same messages. The cause is load, not this change.
- `check:band-song-edit` was red once in setup, on "the library", before any live case ran. Its three phones made their first page load at the same time. They now start one after another. No assert changed. The next two runs were green, one of them at 100% CPU.
- `check:song-import`: exits 1 on `perf 2` (100 text files within 5 s at 4 times CPU slowdown). `perf 2` is red on the untouched base too (17539 ms), so I ask for no re-pin. CI on Linux has to settle it. In the first head run `R10s` was also red, on "timed out waiting for the library", the page load before the case starts. It passed on the one rerun.

## Asserts and fixtures changed in other checks

- `scripts/check-band-song-open.ts`, case `member-read-only`.
  - Old: the items a player can tap in More are `["Song timing"]`, for a member and for the owner.
  - New: `["Song timing"]` for a member, `["Song timing", "Edit"]` for the owner. The rest of the case is unchanged.
- `scripts/check-chord-edit.ts`, stub server only, no assert changed. `/api/bands/*` answered 404, so the page said the band was gone, and C9 passed only when it was faster than that reply. It now answers 503. C9 failed the same way on the untouched base (`20261229-073058-244650-c9-base.log`).

## For the reviewer

1. The main script is 274.05 KB gzipped, against 273.83 KB at the branch point. That is +0.22 KB, inside the +0.3 KB cap. The base was already over the older 272.2 KB ceiling, as the launch note says, so head is over it too.
2. A member still sees a greyed-out Edit in More, with the note "Only songs you made can be edited." `OverflowMenu` in `src/controls.tsx` always draws it, and that file is not this cook's. The checks read "no Edit" as "no Edit that can be tapped". The owner sees the same note under a greyed-out Delete.
3. I read "the key is not part of a chart edit" as: the setlist's `keys` never change. The editor's Key field, which is the chart's written key, stays.
4. **Replace with mine** replaces the whole chart, tempo included.
5. Each save, and each return to the app on a band song or a band setlist, reads the band's library once.
6. The path-jail log has "would block" lines for this session. I wrote temp paths as shell variables, which the hook could not read. The scratch worktrees were all under the temp folder and are removed.
7. These light-gate guards were not run here: settle, setlist-builder, import-setlist, offline, song-import-pdf, gig-songs, screens, gig-past-dates, tab-retire. `premerge.sh` runs them.
8. Skipped in Claude Code: the poteto-mode step that gives the code to a subagent. No `Agent` tool was offered.

## Edge cases, Dec 26 PLAN 5.12

| Row | Case in `check:band-song-edit` |
|---|---|
| EC-04 | the `no-signal` cases |
| EC-137, EC-140 to EC-142, EC-169 | `no-signal`, a reply that never comes |
| EC-154 | `owner-edits`, "Edit keeps the address" |
| EC-256 | `refusals`, `private-paste`, `conflict`, `signed-out-mid-edit`, `removed-mid-edit`, `typed-on` |

## Evidence

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_band-song-owner-edit_20261229-063347\tool-logs`. The three green runs of `check:band-song-edit` are `20261229-073822-244936-new.log`, `20261229-093409-252301-new.log` and `20261229-094230-252523-new.log`. The red run on the base is `20261229-064726-241475-new-red.log`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| the owner's edit reaches the band, not My Songs | `owner-edits`, three green runs | PASS | the three runs above |
| bite proof: `replaceOwnSong` added after a band save | `owner-edits` is red on "My Songs is unchanged" | PASS | `20261229-094706-252742-bite.log` |
| nobody else may edit | `member-no-edit`, `creator-not-sharer` (403 `not-yours`) | PASS | the three runs above |
| a second phone's save is not overwritten | `conflict` | PASS | the three runs above |
| a retry saves once, nothing locks | the `no-signal` cases | PASS | the three runs above |
| Private stays private, sign-out keeps the text | `private-paste`, `signed-out-mid-edit` | PASS | the three runs above |
| the shared key is untouched | `key-untouched` | PASS | the three runs above |
| the save's outcome is a pure function | `outcome-unit` | PASS | the three runs above |
| widths 360 to 1280 px, day and stage | `widths`, and `shots/` at 390 and 1280 px | PASS | `20261229-094230-252523-new.log` |
| main script within base + 0.3 KB | 273.83 KB to 274.05 KB | PASS | `20261229-064253-241113-size-base.log`, `20261229-095349-253136-size-head.log` |
| main script within the older 272.2 KB | base 273.83 KB, head 274.05 KB | FAIL, already over at the base | the same two logs |
| `src/App.tsx` no longer than the base | 422 lines, and G1 in `check:metronome-start` | PASS | `20261229-090440-250919-metronome-start.log` |
| `check:chords` | exit 0 | PASS | `20261229-071048-242743-chords.log` |
| `check:new-song` | exit 0 | PASS | `20261229-074940-245328-new-song.log` |
| `check:chord-edit` | exit 0 | PASS | `20261229-074504-245167-chord-edit.log` |
| `check:lyric-edit` | exit 0 | PASS | `20261229-080135-246088-lyric-edit.log` |
| `check:band-song-open` | exit 0 | PASS | `20261229-074940-245325-band-song-open.log` |
| `check:edit-cleanup` | exit 0 | PASS | `20261229-082410-248182-edit-cleanup.log` |
| `check:metronome-start` | exit 0 | PASS | `20261229-090440-250919-metronome-start.log` |
| `check:band-db-truth` | exit 0 | PASS | `20261229-075722-245852-band-db-truth.log` |
| `check:one-copy` | exit 0 | PASS | `20261229-082410-248181-one-copy.log` |
| `check:chordpro-phone` | exit 0 | PASS | `20261229-080256-246286-chordpro-phone.log` |
| `check:portable`, `check:legal-audit` | exit 0 each | PASS | `20261229-071000-242640-portable.log`, `20261229-071028-242687-legal-audit.log` |
| types | `npx tsc --noEmit`, exit 0 | PASS | `20261229-082410-248183-tsc.log` |
| no deploy, no secret read | search of all 187 tool calls in the three sessions, up to 10:04 AM. The 5 hits are my own searches for those words | PASS | `20261229-100434-253749-no-deploy-all.log` |
| CI Deep verify on Linux | not run, the branch is not pushed | UNPROVEN | none |
| `check:song-import`, every case but `perf 2` | one red, `perf 2`, the same as the base | PASS | `20261229-100150-253567-size-head.log` |
| `check:song-import` `perf 2` | red on the base and on head, on this laptop | UNPROVEN | `20261229-064253-241113-size-base.log`, `20261229-100150-253567-size-head.log` |
