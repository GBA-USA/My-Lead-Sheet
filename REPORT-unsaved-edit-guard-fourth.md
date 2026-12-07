# REPORT: unsaved-edit-guard, fourth fix (PR #147)

## HANDOFF

- Goal: PR 147 passes the two-reviewer deep review with P2-1..P2-5 closed, in one round.
- Repo/branch: GBA-USA/My-Lead-Sheet cook/unsaved-edit-guard -> PR 147 into mls-int-20261113.
- Laptop: CaptainAwesome, worktree wt-fix-fourth-pr147, detached. Started at 59002fc. Code head 57c0743, then this report. Not pushed. 0 behind origin/mls-int-20261113 after a fetch at 12:34 AM ET on Nov 30, so no merge.
- Done when, filled in:

| # | Item | Result |
|---|------|--------|
| 1 | check:unsaved-edit-guard green with the new cases | `q: [ueg-green] exit=0`, 3 runs in a row (00:47:10, 00:49:40, 00:51:50). Each run printed 18 `ok` lines, 0 `FAIL` and `all passed` |
| 2 | Bite proof for P2-1, red at 59002fc and green after | Red: the final check script on `src/editor-draft.ts` as it is at 59002fc exits 1 with FAIL 11, 12 and 17 (`mut-m0`, lines below). Green: item 1 |
| 3 | `npm run build`, check:privacy, check:portable, check:one-copy | `q: [build] exit=0`, 3 runs in a row (00:47:46, 00:50:14, 00:52:10), `q: [privacy] exit=0` (00:48:15, `20261130-004748-46129-privacy.log`), `q: [portable] exit=0`, 3 runs in a row (00:48:20, 00:50:22, 00:52:15), `q: [one-copy] exit=0`, 3 runs in a row (00:48:22, 00:50:26, 00:52:16) |
| 4 | Everything committed | 4930e06 (tests), a2381e8 (fix), 57c0743 (check script), then this report |
| 5 | Both pre-push reviewers PASS | Pending. The launcher runs them on this commit after the session stops |

- Ruled out, none used: retries, wider timeouts, looser comparisons, skipping or weakening a case, undoing the song-editor loader split, re-measuring check:song-import perf 2 on Windows, CI config changes, force-push, gh, Preview/Live, main, Brian's repo, Cloudflare Access.
- Stop if: no fix needed a product choice. QUESTIONS.md is unchanged this round. One behavior was left as it was and is named under "Left as it was".
- Rounds: one fix round in three sessions, and no review round yet.
  1. Nov 29, 10:45 PM ET, until the Claude 5-hour limit (70.7 minutes of fix time, from the session 2 handoff note): 4930e06 and a2381e8.
  2. Nov 30, 12:05 to 12:33 AM ET, ended on the 200K context budget: 57c0743, the rows file, the red and green proof, mutants m0 and m2.
  3. Nov 30, from 12:33 AM ET: the nine other mutants, the pass conditions run again on the final code, this report.
- Reviewer verdicts: spec (claude-opus-5-5) pending, standards (claude-sonnet-5-5) pending.
- pstack skills loaded: poteto-mode and docs/harness/claude-code.md in every session. Sessions 1 and 2 also loaded playbooks/bug-fix.md, the principle leaves prove-it-works, fix-root-causes and test-behavior-not-implementation, unslop and no-comments. Session 3 loaded playbooks/session-pickup.md and the prove-it-works leaf. Skipped: the no-comments subagent (the session has no Agent tool), `/deslop` (cursor-team-kit is not installed), technical-writing (context budget in session 2).

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-unsaved-edit-guard-fix-fourth-fable_20261130-000542\tool-logs\`. The result lines are in `chain.txt` and `mutants.txt` one folder up.

## What closes each finding

| Finding | Closed by | Proof that the case bites |
|---|---|---|
| P2-1 Discard in tab B drops tab A's live edit | The fix in `src/editor-draft.ts` (a2381e8). Case 11: tab B is on the song page while tab A edits, B taps Discard changes, A keeps its change again with no keystroke, A reloads, and the note still offers A's change. Case 12: tab B takes the change over, A says the song is open in another tab and leaving A asks first. B cancels and A's change is kept again | Red at 59002fc (m0). m2 and m3 take out one half of the listener each |
| P2-2 Delete removes the kept edits | Case 13: after Delete, `leadSheetsEditDraft.<id>` and `leadSheetsEditDraft.<id>.<account>` are gone and another song's kept edit stays | m5 |
| P2-3 not-kept, account switch, a fired beforeunload | Case 14: on a full phone `writeRaw` refuses, the editor says it couldn't keep a copy, nothing is stored, a `beforeunload` fired at the page comes back cancelled, and a real reload asks "Leave site?". Case 15: the account changes while Edit is open, to another account and to signed out, and nothing is ever stored under the new owner's key. Case 16: Edit opened before the phone can name its account | m7 (14), m4 (15 and 16, the mutant the finding names), m8 (16), m6 (the question is never armed) |
| P2-4 seeded loop for the codec | `parseKept` is exported. Case 17 reads 2,200 seeded texts: whole changes with odd letters and extra fields, and the same cut short, with a field gone or of the wrong type, a bad keyMode, no `over`, a form that is no form, one letter changed, and noise. The reader never throws. It answers null or a change of exactly the eight text fields with keyMode major or minor | m10, m11 |
| P2-5 two missing EDGE-CASES rows | EC-42 (fix round 1, the loader split) and EC-43 (the deep round, the editor script fails to load) in `C:\Users\guard\cooks\reports\pr147-fourth-fix\EDGE-CASES-rows.md`. EC-44 is this round's own row. EC-45 records the hang found in the check | The rows are quoted below |

A fired `beforeunload` is asserted in cases 12, 14, 15 and 16 (`asksToStay`). Cases 12 and 14 also reload for real and answer the browser's question with Stay (`reloadAsks`).

## First cause and the fix

`useKeptEdit` reconciled the editor's change with storage only when the editor's own form changed. Tab B's Discard changes removed the key under tab A's open editor. A's form had not changed, so A read nothing, said nothing, and armed no `beforeunload`. A reload of A then found nothing kept.

The fix is in `src/editor-draft.ts` only. The hook listens for the `storage` event of its own key and runs the same reconcile again.

- A kept edit another tab removed is written back. The change is kept, so the editor says nothing and leaving asks nothing.
- A kept edit another tab wrote over is that tab's. This editor says the song is open in another tab, and leaving asks first.
- An editor still never writes over text it neither opened on nor wrote, so two tabs cannot fight over the key.

The app never calls `localStorage.clear()` (searched `src/`), so an event with no key cannot come from the app.

## Red before, green after

Red, the final check script with `src/editor-draft.ts` as it is at 59002fc (`mut-m0`, log `20261130-003010-45170-mut-m0.log`, exit=1, `3 failed`):

```
FAIL 11. ... timed out waiting for tab A to keep its change again after tab B's Discard changes (before this fix it stays gone, and a reload of A loses it with no word)
FAIL 12. ... timed out waiting for tab A's word that the song is open in another tab, with no keystroke in A (before this fix A says nothing, and a reload of A loses its change with no word)
FAIL 17. ... src/editor-draft.ts exports parseKept
```

Cases 1 to 10 and 13 to 16 print `ok` in that run. Commit 4930e06 holds the same red state, the tests alone on 59002fc's source.

Green, the final code:

```
00:47:10 q: [ueg-green] exit=0  20261130-004543-45983-ueg-green.log
00:47:46 q: [build] exit=0  20261130-004710-46057-build.log
00:48:15 q: [privacy] exit=0  20261130-004748-46129-privacy.log
00:48:20 q: [portable] exit=0  20261130-004815-46188-portable.log
00:48:22 q: [one-copy] exit=0  20261130-004820-46228-one-copy.log
00:49:40 q: [ueg-green] exit=0  20261130-004822-46258-ueg-green.log
00:50:14 q: [build] exit=0  20261130-004940-46365-build.log
00:50:22 q: [portable] exit=0  20261130-005015-46439-portable.log
00:50:26 q: [one-copy] exit=0  20261130-005023-46474-one-copy.log
00:51:50 q: [ueg-green] exit=0  20261130-005027-46509-ueg-green.log
00:52:10 q: [build] exit=0  20261130-005151-46593-build.log
00:52:15 q: [portable] exit=0  20261130-005210-46638-portable.log
00:52:16 q: [one-copy] exit=0  20261130-005215-46672-one-copy.log
```

A green run of the check prints 18 `ok` lines (cases 1 to 17, with 3a and 3b) and `all passed`. The original brief asks for three green runs in a row. The check, the build, check:portable and check:one-copy each ran 3 times in a row on the final code, all exit 0, and check:privacy ran once.

No assert of cases 1 to 10 changed. `git diff 59002fc..HEAD -- scripts/check-unsaved-edit-guard.ts` removes two lines only, the `/api/me` stub's answer. The same answer now sits in a function, so a case can hold it until Edit is open. With nothing held it answers at once, as before. package.json is unchanged this round.

## Mutants

Each row changes the app, runs the whole check, and restores the file. A mutant must turn its case red.

| Mutant | Change | Expected red | Got | Log |
|---|---|---|---|---|
| m0 | the fix taken out: src/editor-draft.ts as it is at 59002fc | 11 12 17 | exit=1, red 11 12 17 | `20261130-003010-45170-mut-m0.log` |
| m2 | the listener hears another tab's writes but not its removals | 11 12 | exit=1, red 11 12 | `20261130-002801-44949-mut-m2.log` |
| m3 | the listener hears another tab's removals but not its writes | 12 | exit=1, red 12 | `20261130-004239-45786-mut-m3.log` |
| m4 | key !== home.current taken out: an account switch writes under the new owner's key | 15 16 | exit=1, red 15 16 | `20261130-003347-45296-mut-m4.log` |
| m5 | Delete no longer removes leadSheetsEditDraft keys | 13 | exit=1, red 13 14 | `20261130-003503-45372-mut-m5.log` |
| m6 | the beforeunload question is never armed | 12 14 | exit=1, red 12 14 15 16 | `20261130-004013-45656-mut-m6.log` |
| m7 | a refused write (full phone) is treated as kept | 14 | exit=1, red 14 | `20261130-003622-45464-mut-m7.log` |
| m8 | an unnamed start never takes the first named key as home | 16 | exit=1, red 16 | `20261130-003846-45588-mut-m8.log` |
| m9 | another tab's kept edit is written over (no other-tab state) | 3b or 12 | exit=1, red 3b 4 12 | `20261130-004354-45859-mut-m9.log` |
| m10 | parseKept accepts any keyMode | 17 | exit=1, red 17 | `20261130-003728-45528-mut-m10.log` |
| m11 | parseKept lets JSON.parse throw | 17 | exit=1, red 17 | `20261130-004129-45721-mut-m11.log` |

m0 is the fix taken out. m6 turns 15 and 16 red as well as 12 and 14, since all four assert that leaving asks first. m9 also turns case 4 red on "Edit with nothing changed, then a reload: no note", which follows from 3b stopping part way with a change still kept (inferred from the assert). m5 also turns case 14 red, and that follows from 13: case 13 stopped before it threw away the other song's kept change, so in case 14 the full phone's write replaced a longer text and fit. That is inferred from the failing assert ("on a full phone the editor says it couldn't keep a copy") and the code, not run apart.

## EDGE-CASES rows

Written to `C:\Users\guard\cooks\reports\pr147-fourth-fix\EDGE-CASES-rows.md`, one row per line. The brief asks for EC-42 and EC-43. EC-44 is there because REVIEW.md wants a row for each fix round. EC-45 records the hang.

```
| EC-42 | A feature's new code lands in the main script and pushes it past a size pin that another check owns. The kept-edit code of the unsaved-edit guard grew the main script past check:song-import perf 1 while the feature's own check was green. The fix moved the song sheets into their own script, loaded when Edit first opens. That split brings a duty of its own: with no signal, Edit must still open on the kept change. | #147 ux-unsaved-edit-guard, fix round 1 (Nov 29): check:song-import perf 1 red, fixed by d658e23 (the song-editor loader split) | check:unsaved-edit-guard case 9: the Edit sheet loads apart from the main script, and with no signal Edit still opens on the kept change. check:song-import perf 1 stays ok (Linux CI judges the pin). | A cook adds code that the main script imports, or moves a screen behind a load on first open. Run the size pin of every check that measures the main script, not only the feature's own check. |
| EC-43 | A screen that loads its script on first open has no answer when the script does not arrive (no signal, a blocked request, a file a deploy removed, see EC-38). After the loader split of EC-42 nothing tested the song editor's script failing to load, and a failed first try at page start was an unhandled rejection. A failed try that is kept also stops every later Edit from opening. | #147 ux-unsaved-edit-guard, deep verify round (Nov 29), fixed by 49e0140 | check:unsaved-edit-guard case 10: with the editor's script blocked and the service worker bypassed, Edit says it couldn't load and Close leaves. Once the script can load, the next Edit opens the editor. No page errors. With the retry broken (the failed try kept) the case fails on "timed out waiting for the editor". | A cook puts a screen behind a load on first open, or changes how a failed load is retried or reported. |
| EC-44 | A copy kept in localStorage that another tab removes or replaces under the screen that owns it. The song editor read its key only when the form changed. Tab B's Discard changes on the song page removed tab A's kept edit while A's editor stayed open and said nothing, and a reload of A then lost the change with no question. The same held when tab B took the kept change over (Keep editing, then typing). The open editor now listens for its key's storage event: a copy that vanished is kept again, and a copy another tab wrote is that tab's, so A says the song is open in another tab and leaving A asks first. | #147 ux-unsaved-edit-guard, deep verify P2-1, fourth fix (Nov 29 to 30), fixed by a2381e8 | check:unsaved-edit-guard cases 11 and 12: tab B on the song page taps Discard changes while tab A's Edit holds a change, A keeps it again with no keystroke, and A's reload still offers it. Tab B takes the change over, A says another tab and a real reload of A asks first. B cancels, A's change is kept again, and A's reload offers A's change. Red on 59002fc. | A cook keeps state in localStorage that two tabs of one account can both write or remove while one of them still shows it. Read it again on the storage event, not only on the owner's next input. |
| EC-45 | A check that makes the browser really ask "Leave site?" waits for ever once a case fails while the page still asks. With the Page domain on, the question waits for an answer, and the next Page.reload and every evaluate wait behind it. scripts/chrome.ts send has no time limit. A mutant of the storage listener failed case 12 with tab A still saying another tab, and case 13's reload then waited 49 minutes. A capture listener that stops the event does not help, because listeners on window run in the order they were added. | #147 fourth fix (Nov 29 to 30), found by a mutant run of check:unsaved-edit-guard | Each case whose editor can say its change is not kept ends with stopAsking, which takes the page's beforeunload listeners off. Proof: with the mutant "the listener hears another tab's writes but not its removals" the check prints FAIL for cases 11 and 12, runs the other cases, and exits 1. Before, the same mutant never got past case 12. | A check arms beforeunload, or opens alert or confirm, on a page driven through scripts/chrome.ts. Make the failure path leave the page asking nothing, and prove it with a mutant that fails the case part way. |
```

## Self-review before the two reviewers

Spec. Each of P2-1 to P2-5 has a named case or file in the table above, and each new case has a mutant that turns it red. The original brief's pass conditions are proven by cases 1 to 10 as they stood at 59002fc, and none of their asserts changed.

Standards. The diff of this round touches `src/editor-draft.ts`, the check script and this report. No UI changed, so GROOVIST-UI-RULES.md has nothing new to judge. The new cases come in pairs: 11 is the kept-again path and 12 the another-tab path, 14 fails on a full phone and recovers with room again, 15 and 16 are the two sides of naming the account. No check, budget or timeout outside this check was touched. The new waits use `until` with its own limit, and `reloadAsks` polls for the browser's question for at most 10 seconds and is only asked where the question is expected. No retry, no `.skip`, no debug log.

Two faults found in session 2 and fixed in 57c0743:

- A case that failed while the page still asked "Leave site?" left the next case's reload waiting for ever (EC-45). Cases 11, 12 and 14 to 16 now end with `stopAsking`.
- 4930e06 had taken a space out of the check's last `console.log` line. It is back.

Known limits of the proof:

- `tsconfig.json` includes only `src`, so `tsc` does not type-check the check script. It runs under `node --experimental-strip-types`.
- `reloadAsks` is proven on headless Edge on this laptop. Linux CI Chrome was not run from here.

## Left as it was

When another tab deletes the song while an editor is open here, the open editor keeps its change again under the same owner's key. At 59002fc its next keystroke did the same, so the fix moves that write earlier and adds no new outcome. Song ids are never reused (the deep verify at 59002fc checked `freeOwnId`), so a kept edit left behind cannot attach to another song. Whether an open editor of a song deleted elsewhere should give up its change is a product choice outside P2-1 to P2-5. This is from reading the code, not from a run.

Nothing else takes a kept edit away from another tab. A search of `src/` finds the key removed only by Discard changes (`dropKeptEdit`), by the editor itself on Save, on Cancel and when a change is taken back (`useKeptEdit`), and by Delete (`removeOwnSong`). Sign-out does not touch it.

## Incident in session 2

- The uncommitted line in `src/editor-draft.ts` that the resume note asked about was a mutant from session 1's script, not a fix. It was restored with `git checkout`.
- Session 1's mutant script was still alive after its session ended. One of its runs had hung since 11:20 PM, and it was changing this tree. Session 2 stopped it, root first. It was this cook's own process. For CoS: a session that ends should stop its process tree, and `npm ci` should not run under a live check.
- The hang had the cause EC-45 records. A capture listener that stops the event was tried first and still hung (exit 124 under a 300 second stop). Taking the listeners off through DevTools `getEventListeners` is what shipped, and the same mutant now ends with exit 1.

## Files

- `src/editor-draft.ts` (a2381e8)
- `scripts/check-unsaved-edit-guard.ts` (4930e06, 57c0743)
- `REPORT-unsaved-edit-guard-fourth.md`
- Outside the repo: `C:\Users\guard\cooks\reports\pr147-fourth-fix\EDGE-CASES-rows.md`
