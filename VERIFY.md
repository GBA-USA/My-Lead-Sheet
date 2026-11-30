VERDICT: FAIL
P2 | CLASS=state-machine | src/song-version.ts:244 | Proven by hand at 3e9488a (headless Chrome, 360 px, probe log tool-logs/20261130-024402-48628-judge-probe2.log): fresh phone, own song local/801, Storage.setItem throws for leadSheetsSongDraft*, Key plus (G major -> Ab major on screen, no draft stored), Back -> #/songs with NO question, reopen -> G major. The change is dropped with no Don't save tap, which breaks the GOAL line and "no path drops a change" (Must handle, data loss). Cause: `left` asks only when `heldDraft(...) !== null`, and `holdDraft` (song-version.ts:135) ignores saveDraft's false. The control run with room asks and keeps Ab major. No case covers it, and check-save-model.ts:140 `leave` writes the same rule into the model, so the model accepts the silent drop. Round 3 left this open, and a PASS with an open P2 breaks the verdict rule.
Nits: P3 | CLASS=other | scripts/check-ux-sheet-controls-save.ts:262 | The Keep row "old leadSheetsScrollVersions rows load as versions" was edited: `opened.save` became `opened.asks`. The removed Save button cannot be asserted any more, and the new assertion is the same fact on the new screen, so this is not a loosening, but the report does not list it as a Keep-row edit. P3 | CLASS=other | scripts/check-save-model.ts | Ruling (2) named two cases, but the whole model was rewritten (+179 -96). The bar's moves had to go. The stored observables (both drafts, versions, selected, mark, /api/me) are kept, so I see no loosening apart from the P2 rule above. P3 | CLASS=stale-ui | src/version-exit.tsx:24 | Focus goes back to the element that had it when the question opened. That is normally the Back button of the page that has gone, so focus lands on body. P3 | CLASS=other | src/App.tsx:407 | `{sendSong.sheet}<VersionExit .../>` on one line, and the re-export through teach.tsx, keep G3 green on the letter of the rule. P3 | CLASS=other | src/song-version.ts:213 | `nameUnnamed(owner)` writes storage during render. P3 | CLASS=other | src/styles.css | The bar's dead .song-save, .revert-btn, .save-btn and .song-line-error rules are left for p3-edit-cleanup (the file is outside this brief). P3 | CLASS=other | scripts/check-ux-theme-sweep.ts:584 | The `opened` poll sets location.hash as a side effect.

Walked and found met (evidence: the diff plus the case bodies): X1-X20, X6b, X16 focus kept, X16-fill, X17-marks, G1-G3 are present and assert what the case table names; the existing-check edits in check-teach, check-learned, check-heard, check-teach-screen, check-ux-metronome-sheet, check-ux-theme-sweep and check-view-pill V5 follow the table and the rulings; the data-kinds string matches the brief; the CSS uses only tokens that styles.css defines (scrim, surface-2, shadow, on-accent, control-border, danger) and turns the slide off under reduced motion; there are no Worker or SQL changes and no new fetch; the title comes from the reader-built Song. Not rerun here: song-info, song-start and the cook's check runs (already proven at this commit).

## Self-fix pass 1 (2026-11-30), answering the P2 above

The P2 is fixed in 6f6a276 (`src/song-version.ts` only). Test commits came first: 77855b6 (X21, X21b in `scripts/check-save-on-exit.ts`, appended, no existing case edited) and 36bf9df (`scripts/check-save-model.ts`).

Cause: `holdDraft` ignored `saveDraft`'s false, so a change the phone refused to store lived only in the visit, and `left` (which reads the held draft) found nothing and asked nothing.

Fix: one memory keyed by keeper and song. It holds both a change made before the account is named (undefined keeper, as before) and a change the phone refused to store (its own keeper). `heldDraft` reads memory first. Once the owner is named, each render retries refused changes for their own keeper, never another account, then hands unnamed changes to the owner, so the later unnamed change wins. A song deleted while its change sits in memory takes the change with it, at the leave point (`forgetIfDeleted`), and a retry that goes through for a deleted song is taken back.

Red on 77855b6 / 36bf9df (product code unchanged):
```
q: [soe-red] exit=1 ... 20261130-025142-48816-soe-red.log
FAIL X21 drafts key full: ... no question after Back with the drafts key full (at #/songs, the header reads "Groovist Guest")
FAIL X21b drafts key full, then deleted: ... no question after leaving the song before the delete (at #/songs, ...)
q: [model-red] exit=1 ... 20261130-025704-48860-model-red.log
FAIL the question shows while a change waits on an answer after leave (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open → full drafts → up → leave: question should be true, the app has false
```
The handoff expected X21b to be green on HEAD. It was red, at its "Back asks" step, so before the fix it had not yet shown that its last assertion bites. With the memory fix in and no deleted-song handling, it failed at the last assertion:
```
q: [soe-nodelete] exit=1 ... 20261130-025841-48913-soe-nodelete.log
FAIL X21b drafts key full, then deleted: a changed song deleted from More opens no question: 1 dialogs are open after the delete
```
Green on 6f6a276:
```
q: [model-green2] exit=0 ... 20261130-031056-49105-model-green2.log
ok   the Save model: 11003 states, 46478 transitions within 6 moves of 36 phones, 46478 replayed in 103.7s
q: [soe-green2] exit=0 ... 20261130-031252-49135-soe-green2.log   (X1-X21b, G1-G3, no page errors all ok)
q: [portable] exit=0 ... 20261130-031523-49164-portable.log
q: [onecopy] exit=0 ... 20261130-031527-49193-onecopy.log
q: [ux-scs] exit=0 ... 20261130-031550-49233-ux-scs.log   (check:ux-sheet-controls-save, temp copy, line 15 only, deleted after)
q: [tsc] exit=0 ... 20261130-031037-49076-tsc.log
```
(logs in `runs/My-Lead-Sheet_mlsb-ux-p3-save-on-exit-self-fix1-s2_20261130-024531/tool-logs/`)

Model change (36bf9df): `State.refused` per named owner. `writeDraft` with full drafts keeps the stored draft and holds the value in `refused`. `heldOf` reads `refused` first. `settled` retries `refused` once the owner is named and there is room, then hands `unnamed` over. A reload clears `refused`. The probe re-renders on a `full` move so the app settles where the model does. The leave rule is unchanged; with `refused` it is true whenever a change exists.

Runtime: the model took 40-64s in earlier green runs and takes 103.7s now. A first fix that read the library on every flush took 300.6s, so the library read now happens only after a held write goes through.

Nits:
- Keep-row edit, now listed: `scripts/check-ux-sheet-controls-save.ts` "old leadSheetsScrollVersions rows load as versions": `opened.save` became `opened.asks`. The Save button is gone, and the new assertion states the same fact on the new screen.
- `scripts/check-save-model.ts` was rewritten (+179 -96) in the earlier pass, not only the two cases ruling (2) named. The bar's moves had to go. Every stored observable is kept. This pass adds `refused` and the re-render on `full`.
- Render-time writes (`song-version.ts` `nameUnnamed`, now `flushMemory`): still there, and wider. While the drafts key is full, each render retries the refused write. The retry is idempotent, the same value to the same key.
- Not changed in this pass: version-exit.tsx focus return (it lands on body when the Back button's page has gone), the App.tsx one-line mount, the dead bar rules in styles.css, and the check-ux-theme-sweep `opened` side effect.

Leftover risk: a reload or a closed tab while the drafts key is full loses a change that lives only in memory. The question still asks on every in-app way out. The brief rejects `beforeunload`.
