# band-play-fix

Play Solo plays a band setlist from the phone with no server read again. A cached band song stays on screen when the
server gives an error that says nothing about the band. `check:live-choice` and `check:chord-edit` pass, and
`check:band-song-open` still passes all 31 cases.

Branch `cook/band-play-fix`, base `710aa8eb9`. Not pushed, no PR, not deployed.

## Root cause

Both faults are in `src/band-play.tsx`, which arrived with #347. Both reproduced on the untouched base.

1. **solo-no-request.** `useBandPlay` called `askBand` on every visit with a signal, whatever the phone held. Play Solo
   opens `#/live/band/<band>/<setlist>/0`, so it sent `/api/bands/library`. Base log: "no request with a signal" fails.
2. **C9.** `askBand` treated every 4xx except 401 and 429 as "this band is not yours" (`out`). `out` empties the list of
   places the song may come from, so the phone's copy went too. The check's stub answers 404 `not-found`, which the
   Worker uses for a path it does not know. Base log: "timed out waiting for band song chart".

## What changed

Only `src/band-play.tsx` (+29, -7).

- **Real refusals are named.** `not-a-member`, `guest`, `no-band` and `bad-request` take the song down. A 401 still means
  signed out. These are the refusals the library route gives for a band, read from `worker/room-members.ts` and
  `worker/room-guest.ts`. Any other error now counts as no answer, so the phone's copy stays, and a song the phone lacks
  offers Try again.
- **A band setlist opened from its list plays from the phone.** The list is the band page or the Setlists tab. If the
  phone lacks the setlist or the song that is up, it asks the server then.
- **An address, a link or a reload still asks**, though the phone holds the setlist.

## Differences from the brief

"This phone can already play it, so send nothing" cannot be the whole rule. `check:band-song-open` has a setlist taken out
of the band while the phone still holds it, and requires the page to say so. The screen the player came from tells the
two apart, so that is what the code reads.

## Choices to know about

- **A tap on a song in the open setlist also sends nothing.** It writes the same kind of address as Play Solo, so
  `src/band-play.tsx` cannot tell them apart.
- **A bandmate's change can show late.** If someone changes the setlist's key after the list was read, a player who opens
  it from that list sees the old key until the next read. #347 corrected that within one read. This follows from
  "Play Solo must not send". The band page reads the band when it opens and when the app comes back into view. On the
  Setlists tab, a tap before the tab's own sync lands plays the older copy.
- **Play Solo with no signal, then the signal returns.** The app asks the server once at that point, as before this fix.
- **Main script size.** 273.83 KB to 273.98 KB gzipped, +0.15 KB.

## Checks not added

`package.json` and `scripts/` are not in this cook's files, so no `check:*` was added. The two red checks already cover
the bugs. `reports/band-play-fix/probe.ts` covers the paths they leave open, on a real Worker and a real browser. Moving
its cases into `check:band-song-open` would keep them in CI.

## Not run

Full `npm run verify`, as the brief says. CI Deep verify on Linux has not run on this branch.

The edge-case row is in `EDGE-CASES-row.md`, ready to paste as EC-279.

## HANDOFF

```
GOAL: Fix the two Deep verify failures on mls-int-20261113 at 710aa8eb9: check:live-choice solo-no-request and check:chord-edit C9.
DECIDED: Only src/band-play.tsx changed. Named refusals hide the phone's copy, any other error keeps it. A band setlist opened from the band page or the Setlists tab asks the server only for what the phone lacks. An address or a reload always asks.
REJECTED: Never asking when the phone holds the setlist (breaks check:band-song-open "a song or a setlist that left the band"). A time limit on the last read (a timer decides what the player sees). Changing either red check.
DONE MEANS: Root cause above. check:live-choice, check:chord-edit and check:band-song-open exit 0 on the laptop.
NEXT: Operator review, merge, then CI Deep verify on Linux.
NEEDS TERRY: nothing.
```

## EVIDENCE

Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_band-play-fix_20261229-071352/tool-logs/`.

| Objective | Proof | Result | Log path |
|---|---|---|---|
| solo-no-request fails on the base | `npm run check:live-choice`, exit 1, that case alone | reproduced | `20261229-071659-874-25288-78435-base-live-choice.log` |
| C9 fails on the base | `npm run check:chord-edit`, exit 1, that case alone | reproduced | `20261229-071955-807-25288-6059-base-chord-edit.log` |
| build | `npm run build`, exit 0 | PASS | `20261229-072201-481-8528-12295-fix-build.log` |
| solo-no-request | `npm run check:live-choice`, exit 0, 20 ok, same case list as the base | PASS | `20261229-072228-690-35360-74681-fix-live-choice.log` |
| C9 | `npm run check:chord-edit`, exit 0 | PASS | `20261229-072228-748-31692-33862-fix-chord-edit.log` |
| the server supplies a song the phone lacks | `npm run check:band-song-open`, exit 0, 31 ok, `server-read` among them | PASS | `20261229-072228-849-37340-82978-fix-band-song-open.log` |
| no read from a list, one read for a missing song or setlist, a read from an address, cached copy kept or hidden by refusal | `probe.ts`, exit 0, 12 ok | PASS | `20261229-072325-786-36780-73627-fix-probe.log` |
| the probe fails on the base | 5 cases red | PASS | `20261229-072544-676-41312-2787-bite-mut.log` |
| no server read when the phone lacks the song | `list-lacks-song` and `list-lacks-set` red | PASS | `20261229-072545-145-38508-34608-bite-m1.log` |
| never ask, wherever the player came from | 10 cases red, `address-asks` and `list-then-gone` among them | PASS | `20261229-072545-530-35988-56041-bite-m2.log` |
| `not-found` counted as a refusal again | `cached-stays: 404 not-found` red alone | PASS | `20261229-072745-198-41008-79563-bite-m3.log` |
| `guest` left out of the refusals | `refused-hides: 403 guest` red alone | PASS | `20261229-072745-336-36164-68819-bite-m4.log` |
| neighbour check, not named in the brief | `npm run check:abuse-hardening`, exit 0 | PASS | `20261229-072922-233-4772-66332-near-abuse-hardening.log` |
| neighbour check, not named in the brief | `npm run check:setlist-band-refs`, exit 0 | PASS | `20261229-072926-025-13220-27363-near-setlist-band-refs.log` |
| neighbour check, not named in the brief | `npm run check:song-notes`, exit 0 | PASS | `20261229-072929-218-31420-4298-near-song-notes.log` |
| neighbour check, not named in the brief | `npm run check:ux-gig-view`, exit 0 | PASS | `20261229-073035-181-20696-64301-near-ux-gig-view.log` |
| neighbour check, not named in the brief | `npm run check:shared-setlists`, exit 0 | PASS | `20261229-073043-959-22260-54721-near-shared-setlists.log` |
| neighbour check, not named in the brief | `npm run check:song-import`, exit 0 | PASS | `20261229-073059-949-41188-90611-near-song-import.log` |
| pstack loaded | `/pstack:poteto-mode` loaded in this session, with the Claude Code adapter, the Bug fix playbook, `unslop`, `principle-fix-root-causes` and `principle-prove-it-works` read | yes | this session |

pstack steps not done: no subagents, since this session has no Agent tool. `deslop` from `cursor-team-kit` is not
installed. The playbook's PR step is barred by the brief.
