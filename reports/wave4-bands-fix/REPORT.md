# Wave 4 bands fix

The goal was to fix the one guard failure in `src/band-song-save.ts` and re-pin three stale checks, so the combined Wave 4 bands
tree is ready to merge into `mls-int-20261113`.

**All four failing checks now pass, and so do the five regression commands in the brief.** CI Deep verify on Linux has not run on
this tree, and the light gate was not run here as one command.

- Branch `cook/wave4-bands-fix`, base `288e2a9c`. The code and checks are in `89108df9`. Later commits are paperwork only.
- Nothing was pushed or deployed. The preview address is https://my-lead-sheet-preview.pages.dev, and it does not have this work.
- pstack: confirmed. This cook ran `/pstack:poteto-mode` from pstack 0.15.46 on `claude-opus-5-6`, in two sessions. The first
  session did the code and the checks. The second wrote this paperwork and read the saved logs again.

## What changed

- `src/band-song-save.ts`: `sendChart` now limits the wait for the headers, then the wait for the body, inside its own `send`.
  It no longer wraps the whole `api()` call. `ask` in `src/shared-setlists.ts` has the same shape.
- `scripts/check-share-cleanup.ts`, `scripts/check-band-mine-link.ts`, `scripts/check-live-banner.ts`: re-pinned, see Rule flips.
- `reports/wave4-bands-fix/body-stall-probe.mjs`: a new probe for a reply whose headers arrive and whose body never does.

The longest wait for a save is now 15 s for the headers plus 15 s for the body. It was 15 s in total.

`src/gig-live.tsx`, `src/live-banner.tsx`, `scripts/check-import-setlist.ts` and `scripts/check-chord-edit.ts` have no diff
against the base.

The main script is **274.45 KB gzipped**, against a target of about 274.4 KB. It is still over the older 272.2 KB ceiling. It was
over before this cook too: 273.83 KB at the branch point of the two combined branches.

## Rule flips

| Check | Old | New |
|---|---|---|
| share-cleanup | "kept: SetlistEditor, which the sharer's Edit in Shared with me opens" | Dropped, because `SetlistEditor` is gone. The two variables that only this assert used went too, and the header comment no longer names it. |
| band-mine-link `editOn` (edit-on-both, fresh-phone) | After Edit in the row menu, a button reads "Edit". | A button reads "Done". |
| band-mine-link one-truth | The hash starts with `#/band/<porch>`, and the row shows in the list. | The hash is exactly `#/band/<porch>?s=setlists&set=<id>`, and the setlist's name field is there. |
| live-banner `openSet` (most cases use it) | A setlist view shows. | A setlist view shows, and the hash is exactly `#/band/<id>?s=setlists&set=<id>`. This is stricter. |
| live-banner nearly-idle, idle-while-shown | Opening the setlist from Shared with me shows Join Live. | A new helper, `openOffer`, opens it. Sam has answered the click question by then, so the app takes him into the session. The helper asserts that, and asserts that no banner shows. It then leaves with Leave on the top bar and opens the setlist again, and Join Live must show. The taps and end asserts after that are unchanged. |
| live-banner nearly-idle | The sessions are made idle before the setlist opens. | They are made idle after Sam leaves. Join Live must show after at least one new read of the gig list. |
| live-banner ask-then-admitted | `button(ASK).click()` | `button(ASK)?.click()`. **This one was not in the brief.** The old line threw once in the before run, when the button went away between the look and the tap. The next assert still needs the ask to be waiting. |

`idle-not-offered` has no edit. It was red because nearly-idle failed first and left its sessions live.

No case was dropped. live-banner runs 17 cases before and after.

## Before

These four ran at base `288e2a9c`, all at once.

| Check | Red cases | Log |
|---|---|---|
| import-setlist | the READ_TIMEOUT_MS guard | `20261229-105036-1524-before-import-setlist.log` |
| share-cleanup | kept: SetlistEditor | `20261229-105037-1525-before-share-cleanup.log` |
| band-mine-link | edit-on-both, one-truth, fresh-phone | `20261229-105037-1526-before-band-mine-link.log` |
| live-banner | nearly-idle, idle-not-offered, idle-while-shown, and also ask-then-admitted, ask-too-late, ended-clears | `20261229-105037-1528-before-live-banner.log` |

The brief does not list the last three live-banner cases. They passed in both full runs after the change. Cause not proven, except
for the throw in ask-then-admitted. Load from four checks at once is a guess.

## Reds after the change

- live-banner: the first full run was red on the three idle cases (`20261229-105318-1766-live-banner.log`). `openOffer` was not
  finished, and it did not find Leave on the top bar. The final script has one full green run, plus nearly-idle green alone.
- live-choice: the first run was red on `slow-end`, "a Next button to tap" (`20261229-105611-2147-live-choice.log`). The one rerun
  was green. The band-setlist-manage cook saw the same red and the same green rerun. Cause not found.
- one-copy: red twice while other checks ran, only on their temporary `worker/.wrangler/tmp` bundles. It is green with no Worker up.

## The new asserts fail when the code is wrong

| Broken on purpose | What went red | Log |
|---|---|---|
| The limit on the body removed from `sendChart` | body-stall probe, "no-signal: a reply that never comes" | `20261229-110149-1462-stall-mutant.log` |
| Idle limit in `src/gig-state.ts` set to 7 h | nearly-idle | `20261229-105924-2550-bite-idle-7h.log` |
| Idle limit set to 10 h | idle-not-offered | `20261229-110002-2604-bite-idle-10h.log` |
| Idle limit set to 10 h, without idle-not-offered before it | idle-while-shown | `20261229-110149-1460-bite-idle-10h-while-shown.log` |

## For the operator

1. **Accept or refuse one behaviour.** Opening a band setlist from Shared with me takes a lineup player into the live session with no
   tap, once that player has answered the click question. It came with band-setlist-manage (EC-281) and I did not change it.
   live-banner now asserts it, so refusing it means changing `openOffer` too.
2. **No permanent check covers a stalled body.** `check:band-song-edit` holds back only the headers, and it was not in this cook's
   files. The probe covers the body for now.
3. **One comment is out of date.** `SetlistBanner` in `src/live-banner.tsx` says "Under Shared with me no screen holds the band's
   gigs". It is a Live file, so I left it for `live-key-lock`.

The edge-case row is EC-283, in `reports/wave4-bands-fix/EDGE-CASES-row.md`. It still has to be pasted into `EDGE-CASES.md`.

## Results

Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_wave4-bands-fix_20261229-104904/tool-logs/`. Browser checks ran in Edge on
Windows.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Build | `npm run build`, exit 0 | PASS | `20261229-105308-1710-build.log` |
| Headers and body limited separately | `check:import-setlist`, exit 0, 37 ok | PASS | `20261229-105438-1972-import-setlist.log` |
| A stalled body ends in Try again | `body-stall-probe.mjs`, exit 0, 13 ok | PASS | `20261229-110149-1457-stall-fixed.log` |
| share-cleanup re-pinned | `check:share-cleanup`, exit 0, 9 ok | PASS | `20261229-105751-2292-share-cleanup.log` |
| band-mine-link re-pinned | `check:band-mine-link`, exit 0, 24 ok | PASS | `20261229-105318-1768-band-mine-link.log` |
| live-banner re-pinned, no case dropped | `check:live-banner`, exit 0, 17 ok | PASS | `20261229-105855-2483-live-banner.log` |
| nearly-idle passes alone | that case only, 1 ok | PASS | `20261229-105855-2486-live-banner-nearly-alone.log` |
| Band song edit, with no-signal | `check:band-song-edit`, exit 0, 23 ok | PASS | `20261229-105318-1769-band-song-edit.log` |
| Band setlist manage | `check:band-setlist-manage`, exit 0, 33 ok | PASS | `20261229-105511-2020-band-setlist-manage.log` |
| Chord edit | `check:chord-edit`, exit 0, 25 ok | PASS | `20261229-105640-2182-chord-edit.log` |
| Live choice | `check:live-choice`, first run red on slow-end, rerun exit 0, 20 ok | PASS on rerun | `20261229-105855-2485-live-choice-rerun.log` |
| Band song open | `check:band-song-open`, exit 0, 31 ok | PASS | `20261229-105755-2360-band-song-open.log` |
| Main script near 274.4 KB | `check:song-import`, exit 0, 61 ok, 274.45 KB gzipped | PASS | `20261229-105758-2395-song-import.log` |
| No copied helper | `check:one-copy`, exit 0, 43 ok | PASS | `20261229-110144-1344-one-copy.log` |
| Full light gate as one run | not run here | UNPROVEN | none |
| CI Deep verify on Linux | not run, the branch is not pushed | UNPROVEN | none |
