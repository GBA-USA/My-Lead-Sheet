## HANDOFF
GOAL: Inside a band, the creator's "+ Add setlist" opens one sheet: assign one of their own setlists, or Create new and have it assigned on save. The creator can remove a setlist from the band; it stays under Setlists. Members see and play, with no + and no remove.
DECIDED: Claude Code claude-opus-5-6, deep (batch bands-redesign-20261222, wave 4; plan named Claude Duet deep, run on Claude Code because both laptops are idle). Base origin/mls-int-20261113 (74a73cf), Waves 1-3 merged.
- Button (src/band-setlists.tsx, src/band-setlists.css): only when the band view says created. Label "+ Add setlist" (Q-D). Empty band: under "No setlists yet."; a member sees "No setlists yet." alone.
- Sheet (new src/band-assign.tsx), title "Add a setlist to <band>": first row "Create new", then the creator's own setlists on this phone with song counts. A friend's saved link is not listed. Already in this band: "Added", off. Blocked by shareBlock (a song from another band, a Private copy): off, with the existing BLOCKED_WORDS. None: "No setlists yet. Create new to start one."
- Assign: one tap, no question, choice private (Q-C), through the existing requestFollow(owner, { setlistId, bandId, choice }) in src/share-sync.ts (import only). Row reads "Adding…"; sheet closes; list reads again and says "Added <name>."
- Create new opens the setlist builder as Setlists does. src/setlist-builder.tsx: on save, hand the new setlist's id to onClose so the sheet assigns it. Close without saving assigns nothing and leaves no empty setlist. Its own "Share with a band" view is unchanged.
- Row menu on the creator's own rows (src/hold-menu.tsx; hold, menu key or right-click): "Edit" opens the builder on the Mine copy; "Remove from this band" asks "Remove <name> from <band>? It stays in your Setlists." then sends unshare-setlist.
- A row another member shared before the creator rule shows "Shared by <name>" and has no menu for the creator.
- Refusals in words: offline, signed out, switched account, not-creator; the list stays as it was. Offline is a retry, not a queue. A second tap while one assign runs sends nothing; a lost reply never makes a second band row.
REJECTED: new sync code or server routes; changing Setlists > Shared with me; a Private/Public question in the sheet.
Ruled out: editing src/share-sync.ts, src/shared-setlists.ts, worker files, or scripts/check-band-page-setlists.ts.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: fable-plan.md 5.10, 3, 4, 6, 7, Q-C, Q-D; Terry go t2302u (Waves 3-5).
NEEDS TERRY: none.
Decisions locked (planning grill): assign sends private silently (Q-C default); button label "+ Add setlist" (Q-D default).
Context budget: 200K.
Changes: band setlists add "+ Add setlist" and the add sheet for the creator, and a row menu with Edit and Remove from this band.

## Result

The feature is built and committed on `cook/band-assign-setlist`. `check:band-assign` and the 10 other named commands exit 0
on this laptop. CI Deep verify passed at `b51489e5` (run 51925763760). It has not run on fix round 4, because this cook may not push.

Every log named here is in `C:\Users\guard\cooks\runs\My-Lead-Sheet_band-assign-setlist_20261225-222717\tool-logs\`.

## Fix round 1 (2026-12-26)

The check of `6b00271f` failed on two test gaps. It found no product bug, and the new cases found none either, so this
round changes `scripts/check-band-assign.ts` and this report only. No existing case was changed or removed.

| Finding | Answer | Proof |
|---|---|---|
| P2-1 New remove refusals and the retry have no test | FIXED in `13b4fef3` and the commit that adds this section | `check:band-assign` A15 |
| P2-2 Three other new branches have no test | FIXED in the same two commits | `check:band-assign` A16 (band re-read), A17 (builder note), A18 (sharer who left) |

- **A15** refuses the remove with 401, 403 `not-yours`, 400 and 503. Each time it asserts the words, the "Try again" button,
  the row and the band. Then "Try again" sends one request and one band row goes.
- **A16** refuses the add with 400 and asserts "The band didn't take the setlist. Try again later." It also covers the
  re-read answering 401, 503 or 403, an account switch mid-add, and a share that landed but answered 400, which reads as Added.
- **A17** holds the builder's code, then blocks it. Both notes show, and Escape or Close goes back to the sheet.
- **A18** has the sharer leave the band. The row says "Shared by someone who left the band" and has no menu.

**So it cannot come back:** the new WORDS case notes every line the band page and its sheets show during the run. It fails
and names any `WORDS` entry of `src/band-assign.tsx` or `src/band-setlists.tsx` that no case put on screen. A new refusal
line without a case now fails the check. It proves a line was shown, not that it was right; A1 to A18 do that.

### Fails before, passes after

The product already behaved, so the new cases pass on the old product code. The proof that they bite is the WORDS case added
alone to the old check, and one break of the product at a time under the final check. Logs are in
`C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-band-assign-setlist-fix_20261226-014232\tool-logs\`.

| Run | Exit | Failed | Log |
|---|---|---|---|
| Old check at `6b00271f` | 0 | none | `20261226-014341-447-base-band-assign.log` |
| Old check at `6b00271f` plus the WORDS case only | 1 | WORDS, naming 9 lines (below) | `20261226-015011-591-guard-only2.log` |
| **Final check, product unchanged** | **0** | none | `20261226-015211-55-full3.log` |
| `removeWords` returns `""` where it said signed out, not yours or couldn't remove | 1 | A15, A16, WORDS | `20261226-015011-614-mut-words.log` |
| Confirm button always "Yes, remove" | 1 | A15, A16, WORDS | `20261226-015211-56-mut-yes.log` |
| Re-read block becomes `return null` | 1 | A16, WORDS | `20261226-015211-57-mut-reread.log` |
| Re-read block becomes `return WORDS.refused` | 1 | A16 (re-read says signed out), WORDS | `20261226-015413-313-mut-noreread.log` |
| Both builder notes render `null` | 1 | A17, WORDS | `20261226-015413-314-mut-note.log` |
| `WORDS.gone` is `""` | 1 | A18, WORDS | `20261226-015413-316-mut-gone.log` |
| `npm run build` | 0 | none | `20261226-015412-312-build.log` |

- The 9 lines: `switched`, `refused`, `builderTitle`, `opening`, `notLoaded` in band-assign.tsx; `signedOut`, `notYours`,
  `removeFailed`, `gone` in band-setlists.tsx.
- The `return WORDS.refused` break stops A16 before its landed-share step, so no break here proves that one step alone.
- A16 fails in the first two breaks only because A15 stopped before it removed its row.
- The `removeWords` break ran on the check one line before final. That line keeps A17's words across a reload.
- Earlier runs of the WORDS case (`014524-1998`, `014731-273`, `014836-385`, `015011-590`) were red from faults in the new
  case itself, now fixed. They are not proof.
- The WORDS case skips `offlineEmpty`, `opening` and `notLoaded` in band-setlists.tsx, which are older than this PR.
  `check:band-page-setlists` covers `notLoaded`. I found no case there for the other two.
- Not run: the full suite and `npm run verify`, as briefed. Nothing was pushed. The reviewer's P3 notes were left alone.

## Fix round 2 (2026-12-26)

The check of `61fe6b17` failed on two more test gaps. It found no product bug, and the new cases found none either. This
round changes `scripts/check-band-assign.ts` and the paperwork in this folder. `git diff 61fe6b17 -- src` is empty.

| Finding | Answer | Proof |
|---|---|---|
| P2-1 A failed add after the sheet is closed has no test | FIXED in `6ca2fde2` | `check:band-assign` A19 |
| P2-2 The band view retry has no test | FIXED in `6ca2fde2` | `check:band-assign` A20 |
| P2-1 no EDGE-CASES.md row (the earlier finding) | FIXED in `61fe6b17`, before this round | The row is EC-256, at `cooks\EDGE-CASES.md:192` |

- **A19** holds the `share-setlist` reply, taps "Late set", closes the sheet, then refuses the add with 403 `not-creator`. It
  asserts the words under "+ Add setlist", the closed sheet and the unchanged band. Opening the sheet again shows no old
  words, and closing it leaves none under the button.
- **A20** opens the band, goes to Members, refuses `/api/bands/open` and returns to Setlists. It asserts one such read. The
  page keeps its own band view through that switch, so the read is the section's. There is no button and no row menu. Then
  it lifts the refusal, and the next library read brings both.
- **EDGE-CASES row.** The verdict's new row, labelled `EC-next+4` here because `EC-next` was taken, is in `EDGE-CASES-row.md`, in the same commit as the cases. It still
  needs pasting into `cooks\EDGE-CASES.md`, which is outside this cook's path jail.
- **Fetch spy.** A held call now looks for its refusal after it is released. Before, a held add could not be refused. No
  existing case was changed or removed. A3, A13 and A16 also hold a call, and all three pass in the final log.

### Fails before, passes after

Both cases pass on the product code at `61fe6b17`, because that code was already right. The fail-before is one break of the
product at a time. Each break ran in its own scratch worktree at `6ca2fde2`, with `npm run build` first (exit 0 each
time). Only the case aimed at failed. Logs are in
`C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-band-assign-setlist-fix-deep_20261226-024226\tool-logs\`.

| Run | Exit | Failed | Log |
|---|---|---|---|
| M1, the reviewer's P2-1 break: `{false && error && view === "closed" ? (` | 1 | A19, no alert under the button | `20261226-024821-2048-mut-m1.log` |
| M2, the reviewer's P2-2 break: `const retry = (band \|\| offline ? null : setlists) && null;` | 1 | A20, no button after the library read | `20261226-024821-2047-mut-m2.log` |
| M3, no `setError("")` when the sheet opens | 1 | A19, old words in the sheet | `20261226-024822-2084-mut-m3.log` |
| **Final check, product unchanged** (25 `ok`, 0 `FAIL`) | **0** | none | `20261226-025020-802-final.log` |
| `npm run build` | 0 | none | `20261226-025020-801-build.log` |

- Not run: the full suite and `npm run verify`, as briefed. Nothing was pushed.
- The reviewer's P3 nit, the `running` guard on remove, has no case. The brief says to touch nothing else.

## Fix round 3 (2026-12-26)

The check of `5c351cbc` found seven more test gaps and no product bug. This round changes `scripts/check-band-assign.ts` and
the paperwork in this folder. `git diff 5c351cbc -- src worker package.json` is empty.

| Finding | Answer | Proof |
|---|---|---|
| P2-1 A retry clears the old refusal words | FIXED, one assert added | A16 |
| P2-2 Create new is off while an add runs | FIXED, one assert added | A3 |
| P2-3 A block found while the add is on its way | FIXED, new case | A24 |
| P2-4 Edit shows a band song by its title | FIXED, new case | A25 |
| P2-5 A remove whose reply never comes | FIXED, new case | A23 |
| P2-6 The Added or Removed line clears on the next step | FIXED, new case | A22 |
| P2-7 Focus, Tab, backdrop, and Edit closing the menu | FIXED, new case | A21 |

- **A21** opens the sheet, walks Tab through every control and round to the first, then goes back with Shift+Tab. It clicks the
  backdrop and asserts the focus is on "+ Add setlist". Then it picks Edit from a row menu and asserts the menu is gone.
- **A22** opens a setlist while "Added Friday set." shows, goes back, and asserts the line is gone. It does the same for "Removed
  Friday set." by opening the add sheet.
- **A23** lets the remove land and holds its reply for the real 15 s limit. It asserts the offline words, "Try again" and the row
  still there. Then "Try again" removes it.
- **A24 differs from the brief.** Create new saves a name with no songs, and the builder has no song picker before Save. So a
  player cannot pick a Private song first. The case holds the add, puts the Private song in the new setlist from a second tab
  of the same phone (an iframe that writes localStorage), then releases the add. It asserts "Can't be added: it has a song
  someone shared with you as Private."
- **A25** edits a setlist that holds one of the band's songs and asserts the song's title in the builder.
- **Fetch spy.** It can now also hold a reply after the call has landed. No existing assertion was removed or loosened. A19's
  helper for the words under the button moved up so A16 can use it.
- **EDGE-CASES row.** `EC-next+5` is in `EDGE-CASES-row.md`. It still needs pasting into `cooks\EDGE-CASES.md`, which is outside
  this cook's path jail.

### Fails before, passes after

The new cases pass on the old product code, because that code was already right. The fail-before is the reviewer's 12 edits, one
at a time, each in a scratch worktree at `aabb754f`. Logs are in
`C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-band-assign-setlist-fix-third_20261226-033341\tool-logs\`.

| Finding | Edit | Where | Exit | Failed | Log |
|---|---|---|---|---|---|
| P2-1 | delete `setError("");` in `add` | `src/band-assign.tsx:124` | 1 | A16 | `20261226-034048-351-m3-retryClears.log` |
| P2-2 | drop `disabled={adding !== null}` from Create new | `src/band-assign.tsx:236` | 1 | A3 | `20261226-034052-371-m3-createDisabled.log` |
| P2-3 | `if (!me && block) return` | `src/band-assign.tsx:79` | 1 | A24 | `20261226-034513-1019-m3-blockedReason.log` |
| P2-4 | `held={[]}` on the edit builder | `src/band-setlists.tsx:316` | 1 | A25 | `20261226-034101-436-m3-editHeld.log` |
| P2-5 | `api(` for `read(` in the remove | `src/band-setlists.tsx:180` | 1 | A23 | `20261226-034521-1066-m3-removeNoTimeout.log` |
| P2-6 | `onOpen={() => {}}` | `src/band-setlists.tsx:276` | 1 | A22 | `20261226-034730-1126-m3-noticeOnSheet.log` |
| P2-6 | delete `setNotice("");` in the row's `open` | `src/band-setlists.tsx:292` | 1 | A22 | `20261226-034742-1157-m3-noticeOnRow.log` |
| P2-7 | delete the sheet's focus call | `src/band-assign.tsx:218` | 1 | A21 | `20261226-034941-1248-m3-sheetFocus.log` |
| P2-7 | `onKeyDown={false ? trapTab : undefined}` | `src/band-assign.tsx:222` | 1 | A21 | `20261226-035132-1321-m3-tabTrap.log` |
| P2-7 | delete the backdrop's `onClick` | `src/band-assign.tsx:221` | 1 | A21 | `20261226-035105-1290-m3-backdrop.log` |
| P2-7 | delete the focus line in `close` | `src/band-assign.tsx:117` | 1 | A21 | `20261226-034915-1217-m3-closeFocus.log` |
| P2-7 | delete `close();` before `onEdit()` | `src/band-setlists.tsx:165` | 1 | A21 | `20261226-035257-1352-m3-editClosesMenu.log` |
| **none** | **final check, run 1** (30 `ok`, 0 `FAIL`) | | **0** | none | `20261226-034514-1048-clean-1.log` |
| **none** | **final check, run 2** (30 `ok`, 0 `FAIL`) | | **0** | none | `20261226-034656-1095-clean-2.log` |
| **none** | **final check, run 3** (30 `ok`, 0 `FAIL`) | | **0** | none | `20261226-034835-1186-clean-3.log` |
| none | `npm run build` | | 0 | none | `20261226-034505-992-build.log` |

- On the old check, the reviewer's runs of the same edits each gave exit 0, 25 `ok`, 0 `FAIL`.
- `aabb754f` was a local wip commit, now folded into the commit that adds this section. Every run above used the same check
  file as this commit, git blob `3c2a3092`.
- FIX-PROOF.txt has the failing line of each run.
- **Paperwork path.** The runner rule names `reports/mlsb-ux-band-assign-setlist-fix-third/`. The brief's diff rule allows only
  this folder, so the committed files are here and uncommitted copies are at the runner path.
- The first draft of A25 was red once (`20261226-033615-1008-assign-1.log`). It gave its setlist an id another case had
  probably used already. With id 990 it passes.
- The three clean runs ran one after another, with two mutation runs going at the same time in scratch worktrees.
- A first batch ran five checks at once and overloaded the laptop, so it was stopped. Three proofs come from it (the edits of
  P2-1, P2-2 and P2-4). Each failed only the assertion aimed at it. Its one finished clean run also passed
  (`20261226-034055-400-clean-1.log`) and is not counted above. Its empty logs are the stopped runs.
- Not run: the full suite and `npm run verify`, as briefed. Nothing was pushed.
- The reviewer's P3 nits and the `running` guard were left alone, as briefed.

## Fix round 4 (2026-12-26)

The check of `b51489e5` found eight more test gaps and no product bug. This round changes `scripts/check-band-assign.ts` and the
paperwork in this folder. `git diff b51489e5 -- src worker package.json` is empty. The cases are in commit `ee231c55`.

| Finding | Answer | Proof (`check:band-assign`) |
|---|---|---|
| P2-1 Other setlist rows are off while an add runs | FIXED in `ee231c55`, one assert added | A3 |
| P2-2 Focus returns to the sheet after the builder closes | FIXED in `ee231c55`, asserted after Close and after Escape | A6 |
| P2-3 Yes and Cancel are off while a remove runs | FIXED in `ee231c55`, one assert added, and one that both are on again after | A23 |
| P2-4 A remove retry clears the old refusal words | FIXED in `ee231c55`, the retry is held and the confirm has no alert | A23 |
| P2-5 Create new clears an earlier add refusal | FIXED in `ee231c55`, one step added at the end | A16 |
| P2-6 A row both Added and blocked says Added alone | FIXED in `ee231c55`, new case | A26 |
| P2-7 The band re-read never answers after a refused add | FIXED in `ee231c55`, one entry added to the list of refusals | A16 |
| P2-8 A share in another band is not success | FIXED in `ee231c55`, new case | A27 |

- **P2-7** leaves the re-read unanswered for the real 15 s limit, so the case also fails if that read loses its limit.
- **P2-8** has Sam leave the second band through `/api/bands/leave` while the sheet is open, because no route deletes a band. Porch
  Band holds "Porch set" the whole time. The case expects the refusal words, no share request and Porch Band's row unchanged.
- **Fetch spy.** It has one new option, `hangs`, for a call that never answers. No existing assertion was removed or loosened.
- **EDGE-CASES row.** `EC-next+6` is in `EDGE-CASES-row.md`. It still needs pasting into `cooks\EDGE-CASES.md`, which is outside this
  cook's path jail.

### Fails before, passes after

The cases pass on the product at `b51489e5`, because that code was already right. The fail-before is the reviewer's eight edits, in
scratch worktrees at `b51489e5`. Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-band-assign-setlist-fix_20261226-054123\tool-logs\`.

| Finding | Edit | Where | Exit | The only failure | Log |
|---|---|---|---|---|---|
| P2-1 | drop `|| adding !== null` from the rows' `disabled` | `src/band-assign.tsx:246` | 1 | A3: every setlist row is off while the add runs | `20261226-061011-127341-mut-P2-1.log` |
| P2-2 | `}, [covered]);` to `}, []);` | `src/band-assign.tsx:219` | 1 | A6: the focus is on the sheet after the builder's Close | `20261226-061535-127470-mut-P2-2.log` |
| P2-3 | `busy={busy}` to `busy={false}` | `src/band-setlists.tsx:194` | 1 | A23: both buttons are off while the remove runs | `20261226-061845-127638-mut-P2-3.log` |
| P2-4 | delete `setProblem("");` | `src/band-setlists.tsx:178` | 1 | A23: the retry clears the old words | `20261226-061958-127751-mut-P2-4.log` |
| P2-5 | delete `setError("");` in `onCreate` | `src/band-assign.tsx:163` | 1 | A16: Create new clears the last refusal's words | `20261226-062536-127932-mut-P2-5.log` |
| P2-6 | drop `added ? null :` before `shareBlock` | `src/band-assign.tsx:242` | 1 | A26: the Added row has no why line | `20261226-063117-128247-mut-P2-6.log` |
| P2-7 | drop `caught.status === 0 \|\|` | `src/band-assign.tsx:86` | 1 | A16: the offline words when the re-read never answers | `20261226-062822-128095-mut-P2-7.log` |
| P2-8 | `?.some(...)` to `?.length` | `src/band-assign.tsx:73` | 1 | A27: the refusal words | `20261226-064245-128661-mut-P2-8.log` |
| **all eight** | the reviewer's own proof, exit 0 before this round | | **1** | A3, A6, A16, A23, A26 and A27, and knock-ons in A22, UI and WORDS | `20261226-061030-127359-mut-all8.log` |
| **none** | **final check, product unchanged** (32 `ok`, 0 `FAIL`) | | **0** | none | `20261226-054320-126349-clean-draft.log` |
| none | `npm run build` | | 0 | none | `20261226-055211-126883-build.log` |

- The one-edit runs used a scratch copy of the check that stops after the target case and skips the layout measurements. The
  all-eight run and the final check used the committed file, git blob `a2b0b371`.
- With all eight edits in, A16 stops at P2-7 before it reaches P2-5, and A23 stops at P2-3 before P2-4. The one-edit runs prove those two.
- The P2-2 edit stops A6 at the Close step, so no edit here proves the Escape step alone.
- A first batch ran three checks at once beside another session's tests. The laptop ran out of CPU and memory, and four runs failed
  in setup, before any case. That batch was stopped and none of its runs (`mut-` logs from `0552` to `0605`) is proof. The runs above
  went two at a time.
- P2-8 ran twice. In the first run A27 failed as meant, and A11 failed too (`20261226-063259-128341-mut-P2-8.log`). A11 runs before any
  add, so the edit cannot reach it, and it passed in the rerun shown above. A11 looks for "No setlists yet." as soon as the button shows,
  without waiting for the words, so it can miss on a loaded machine. It is an older case and was left alone.
- A second all-eight run (`20261226-064056-128583-mut-all8.log`) was stopped partway because the first had already given the answer.
- Not run: the full suite and `npm run verify`, as briefed. Nothing was pushed. The reviewer's three code nits were left alone, and the
  paperwork nit is fixed in the EVIDENCE table.

## Decisions the brief left open

- **Create new saves an empty setlist into the band.** Save closes the builder and adds the setlist at once, as plan 5.10
  says. The builder only takes songs after a save, so the new setlist goes in with 0 songs. Songs are added through Edit.
- **Built-in sample setlists are not listed.** They are not the creator's own. The gig picker leaves them out too.
- **A creator's own row with no copy in Setlists** has no Edit. Its question is "Remove <name> from <band>? It isn't in your
  Setlists, so this deletes it.", because the brief's words would be untrue there.
- **"Shared by <name>" shows to everyone**, on rows the creator did not share. If the sharer has left, it reads "Shared by
  someone who left the band".
- **One more request per open.** `src/band-page.tsx` does not pass `created` and is not ours, so `src/band-setlists.tsx`
  reads `/api/bands/open` itself. The button and row menus appear once that answer lands. A band page opened with no
  signal has no button.
- **Builder.** `onCreated` is now optional. Callers that pass it behave as before. Without it, Save calls `onClose(id)`.
- **Third copy of the builder's loading note** (`BuilderNote` in `src/band-assign.tsx`). The other two are private to
  `src/library-lists.tsx` and `src/gig-setlist-pick.tsx`, which are not ours. `check:one-copy` passes. Worth one shared
  home later.

## Not done as briefed

- `pstack:poteto-mode` was not loaded. The Skill tool refused it in session 0 ("disable-model-invocation"), and it was not
  in the skill list after that.
- package.json has no `lint` script. ESLint run by hand on the four touched files: `src/setlist-builder.tsx` has the same 9
  findings as the base, `src/band-setlists.tsx` has none, `src/band-assign.tsx` has 1 Fast Refresh warning, and the new
  check has 2 style errors (`any`, unused `_id`).

## Rule flips

No existing check was edited. `scripts/check-setlist-builder.ts` stayed green, so it was not touched. The new check changed
after its first commit (4b858fdc). The first two rows are mistakes found on its first runs. The third made a passing case
stricter:

| Case | Before | After | Why |
|---|---|---|---|
| A4, A7, A9 | `localId` read as Mike | read as Sam | The server tells `localId` only to the row's own sharer, so Mike always gets null. A7's "gone from Porch Band" could not have failed before. |
| A4, A5, A7, A9, A12 | menu opened at once | waits for the row to have a menu | The menu is there once the band view has loaded. |
| A4 | a made-up key event, falling back to a right-click | a real menu key press, a right-click and a real 800 ms touch hold, each asserted | The fallback hid a menu key that did nothing. |

## Bite proof

Red on the base, before any src change: 16 cases FAIL. Only A14 and "no page errors" pass, and both describe what must stay
the same. Log `20261225-224813-108367-assign-base-red.log`.

One break at a time, each put back afterwards. m01 to m13 ran on the check at 8ac42e21, m14 and m15 on 70578c67. Later
cases also fail when an earlier one leaves the band different; the table names the case aimed at.

| Mutant | Exit | Caught by | Log |
|---|---|---|---|
| m01 button for everyone | 1 | A1, A10, A11 | `20261225-234358-111692-bite-m01-button-for-everyone.log` |
| m02 saved link listed | 1 | A2 | `20261225-234606-111802-bite-m02-saved-link-listed.log` |
| m03 "Added" not marked | 1 | A8 | `20261225-234854-112075-bite-m03-added-not-marked.log` |
| m04 sent as public | 1 | A3 | `20261225-235124-112193-bite-m04-sent-public.log` |
| m05 Save drops the new id | 1 | A6 | `20261225-235310-112397-bite-m05-save-drops-id.log` |
| m06 Edit opens a new setlist | 1 | A4 | `20261225-235509-112526-bite-m06-edit-opens-new.log` |
| m07 Remove sends nothing | 1 | A5, A7 | `20261225-235748-112654-bite-m07-remove-sends-nothing.log` |
| m08 offline gives the wrong words | 1 | A9 | `20261225-235941-112735-bite-m08-offline-says-refused.log` |
| m09 menu on another member's row | 1 | A12 | `20261226-000131-112853-bite-m09-menu-on-others-rows.log` |
| m10 band-only row says "It stays" | 1 | A12 | `20261226-000300-112929-bite-m10-band-only-says-stays.log` |
| m11 tap guard removed | **0** | **survived** | `20261226-000427-113024-bite-m11-no-double-tap-guard.log` |
| m12 another account's setlists listed | 1 | A13 | `20261226-000557-113127-bite-m12-left-by-others-shown.log` |
| m13 blocked setlist not marked | 1 | A8 | `20261226-000714-113194-bite-m13-block-ignored.log` |
| m14 no hold on the row | 1 | A4 | `20261226-001634-113459-bite-m14-no-hold-or-key.log` |
| m15 tap guard and row-off both removed | 1 | A3, A13 (the "Adding…" words), not A8 | `20261226-001509-113422-bite-m15-no-guard-no-disable.log` |

m11 and m15 together: with both page guards gone, a double tap still sends one request, so something past the page stops
the second one. That is most likely `requestFollow`, which reads the band before it writes; I did not trace it. A8 therefore proves the outcome, one request and one
row, but would not notice if only the page's own guard were lost.

## Named commands

All ran on the final src code (19d89ff1). Only the new check changed after that commit.

| Command | Exit | Log |
|---|---|---|
| `check:band-assign`, final check, run 1 | 0 | `20261226-001128-113323-assign-5.log` |
| `check:band-assign`, final check, run 2 | 0 | `20261226-001245-113362-final-2.log` |
| `check:band-assign`, final check, run 3 | 0 | `20261226-001354-113360-final-3.log` |
| `build` | 0 | `20261225-231415-109980-named-build.log` |
| `check:band-page-setlists` | 0 | `20261225-231516-110095-named-band-page-setlists.log` |
| `check:setlist-builder` | 0 | `20261225-232229-110539-named-setlist-builder.log` |
| `check:share-follow` | 0 | `20261225-233024-110949-named-share-follow.log` |
| `check:shared-setlists` | 0 | `20261225-233240-111081-named-shared-setlists.log` |
| `check:shared-by-me` | 0 | `20261225-233428-111175-named-shared-by-me.log` |
| `check:hold-setlists` | 0 | `20261225-233539-111236-named-hold-setlists.log` |
| `check:setlist-tap-guard` | 0 | `20261225-233949-111458-named-setlist-tap-guard.log` |
| `check:unsaved-edit-guard` | 0 | `20261225-234229-111570-named-unsaved-edit-guard.log` |
| `check:one-copy` (`worker/.wrangler/tmp` cleared first) | 0 | `20261225-234335-111648-named-one-copy.log` |

## UI proof

The check measures 8 states at 360, 390, 768, 1024 and 1280 px in day and stage (80 screens): no sideways scroll, tap boxes
of at least 44 px (0.5 px tolerance), nothing past the edge, sheet inside the screen. States: empty band for the creator and
for a member, band with setlists for each, sheet with 0, 3 (one Added, one blocked) and 30 setlists, and the remove question.

Screenshots are in `C:\Users\guard\cooks\reports\band-assign-setlist-shots\`. I looked at 13 of the 80: all 8 states at 360 px
(four in day, four in stage), and five at 768, 1024 and 1280 px. The rest were measured by the check only.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Creator-only + and sheet contents | check:band-assign A1, A2, A8, A11 | PASS | `tool-logs\20261226-001354-113360-final-3.log` |
| Assign, follow edits, create new | check:band-assign A3, A4, A6, A7 | PASS | `tool-logs\20261226-001354-113360-final-3.log` |
| Remove, refusals, account switch | check:band-assign A5, A9, A10, A12, A13 | PASS | `tool-logs\20261226-001354-113360-final-3.log` |
| Nothing else broke, on this laptop | A14, the 10 other named commands, UI cases | PASS | "Named commands" table above |
| Nothing else broke, full set, at `b51489e5` | CI Deep verify | PASS | GitHub run 51925763760 |
| Nothing else broke, full set, at the fix round 4 commit | CI Deep verify | UNPROVEN (needs a push, which this cook may not do). Only the check file and this folder changed. | none |
| Fix round 1: P2-1 and P2-2 have cases that fail when the code breaks | check:band-assign A15 to A18 and WORDS, six breaks, build | PASS | "Fix round 1" tables above |
| Fix round 2: P2-1 and P2-2 have cases that fail when the code breaks | check:band-assign A19 and A20, three breaks, build | PASS | "Fix round 2" tables above |
| Fix round 3: P2-1 to P2-7 have cases that fail when the code breaks | check:band-assign A3, A16 and A21 to A25, 12 breaks, 3 clean runs, build | PASS | "Fix round 3" tables above |
| Fix round 4: P2-1 to P2-8 have cases that fail when the code breaks | check:band-assign A3, A6, A16, A23, A26 and A27, 8 edits alone and together, build | PASS | "Fix round 4" tables above |
