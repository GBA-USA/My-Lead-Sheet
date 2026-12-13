## HANDOFF
GOAL: Remove the code the share-storage batch left dead, with no change a player can see, and write the feature map again.
DECIDED: Opus high (off Neon, Terry card t1623s7558): cleanup with an old-vs-new proof. After hold-for-more-tip and aie-feature-map.
REJECTED: any behavior, wording, layout or route change; removing the `band_setlists` table or routes; a new package.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE (8f233d3 = PR 214 head, Dec 11; tab-retire moves these, so re-find them at your start head): src/band-library.tsx:139-210 SetlistEditor (stays: the sharer's Edit in Shared with me calls it), :401-457 setlist tab body; src/band-library-model.ts:52-53 SETLIST_SORTS, :70-93 visibleSetlists; src/band-library.css; EC-57.
NEEDS TERRY: none
Ruled out: worker/ files; src/storage.ts, src/backup.ts, src/data-kinds.ts; any existing check.
Decisions locked (planning grill): the band setlist type and tab are gone; no product line changes here.
Context budget: 200K
Changes: none (removes code with no caller).

# share-cleanup report (cook/share-cleanup, Dec 13 2026)

Start head 34742ca (= origin/mls-int-20261113, merge of PR 236 hold-for-more-tip). Laptop cook (Windows, Edge as CHROME).
The brief's first line asked for `/pstack:poteto-mode` through the Skill tool. The tool refused it ("disable-model-invocation", user-invoke only), so this session worked the brief directly.

## Commits

| Commit | What |
|---|---|
| 8bea33d | `scripts/check-share-cleanup.ts` + the `check:share-cleanup` line in package.json. Red by name on 34742ca (6 FAIL lines, exit 1). |
| 75c1fe2 | Removes the five names from `src/band-library-model.ts`. check:share-cleanup green. |
| 787e6cb | `docs/FEATURE-MAP.md` written again by `scripts/feature-map.ts`. |
| (last) | This report, `EDGE-CASES-row.md`, `old-vs-new.ts` and `old-vs-new.log`. |

## Step 1: what had no caller (searched at 34742ca)

At 34742ca the band setlist tab body was already gone: tab-retire (PR 218) removed it. `SetlistEditor` now sits at src/band-library.tsx:132-206. Every export of the two owned TS files was counted by `grep -rlw` over src/, worker/ and scripts/, all file types. docs/ and the repo-root *.md files were searched for the candidates too. The owned file was left out of the count.

Zero hits outside `src/band-library-model.ts`, and no use inside it except each other:

| Name | Where (34742ca) | Hits outside | Used inside |
|---|---|---|---|
| `CopiedSong` | band-library-model.ts:48 | 0 | no |
| `SETLIST_SORTS` | :52 | 0 | only by `SetlistSort` (:53) |
| `SetlistSort` | :53 | 0 | only by `visibleSetlists` (:70-71) |
| `visibleSetlists` | :70-78 | 0 | no |
| `setlistTags` | :80 | 0 | no |

The search output (`grep -rnw <name> src worker scripts docs *.md`) printed only the definition lines above. These five were removed, and nothing else was.

Kept, with the reason:

| Name | Why kept |
|---|---|
| `SetlistEditor`, `SetlistFields`, `plural` | src/shared-setlists.ts:2 and :338 (the sharer's Edit in Shared with me). check:share-cleanup now guards this. |
| `parseTags` | Used by `SetlistEditor` (band-library.tsx:163). |
| `SONG_SORTS`, `SongSort`, `visibleSongs`, `bandSongRef` | Band Songs (band-library.tsx:408 and :426) and src/library-lists.tsx. |
| `BandSetlist`, `BandLibrary`, `WireBandLibrary` | 9, 14 and 7 files: the Worker types, shared-setlists and storage. The band setlist type stays in the wire shape because `band_setlists` stays (brief REJECTED). |
| Every other export of band-library.tsx | Each has a caller (library-lists.tsx, band-page.tsx, shared-setlists.ts). |
| `LIBRARY_MESSAGES["not-a-band-song"]` ("A band setlist can only hold band songs.") | Wording. No wording change in this batch. The Worker can still send that reason from the kept setlist routes. |
| CSS `.band-library-chips`, `.band-library-chip`, `.band-library-chip[aria-pressed="true"]` (band-library.css:158-181) | No src/ element uses them, but scripts quote the class: scripts/check-ux-layout-fix.ts:238-239 (the `chips` and `PILL` helpers) and scripts/check-band-library.ts:361. Both assert the chips are absent. Rule: one caller left or a doubt, keep it. Removing them would also turn the name scan's "zero hits under scripts/" rule red. |
| Every other class in band-library.css | Each has at least one src/ .tsx/.ts user. Per-class counts are in the step-1 scan (40 classes; the only src=0 rows were the two chip classes). |

## Dead code outside the owned files (listed, not removed)

- `src/song-import-model.ts:67` `export const MAX_PAGES = 60;`: no hit anywhere in src/, worker/ or scripts/, not even in its own file. Found by a scan of all 1261 `export` names in src/.
- Not dead, noted so nobody removes it: `scripts/check-ux-layout-fix.ts:238-239` `chips()` and `PILL` query `.band-page .band-library-chips`, and the cases at :306, :317 and :328 assert on purpose that no chip or pill exists ("the band's filters went with the tab"). check-band-library.ts:361 does the same. These absence guards are why the class name still has callers. Only the three chip CSS rules are dead in effect, and they are kept by the one-caller rule above. A later cook could drop those rules and leave the guards, if the scan rule allows a name that survives only in absence asserts.
- The same scan found 139 src/ exports used only inside their own file (for example `src/share-sync.ts` `shareView`, `src/chat.tsx` `closedRoom`). They are live code with an unneeded `export`, not dead, so they are not listed one by one.

## Proofs

### check:share-cleanup (new)

Cases: the scan reads src/, worker/ and scripts/ (403 files) and skips its own file. One line per removed name. "no removed name has a hit". A planted use is a hit, and whole names only (`SetlistSorts` is not `SetlistSort`). Kept: `SetlistEditor` with its Shared with me caller. Kept: `band_setlists` in worker/.

- Red at 8bea33d (src = 34742ca): `exit=1`, FAIL lines `SETLIST_SORTS: 2 hit(s) at src/band-library-model.ts:52, ...:53`, `SetlistSort: 3 hit(s)`, `visibleSetlists: 1 hit(s) at ...:70`, `setlistTags: 1 hit(s) at ...:80`, `CopiedSong: 1 hit(s) at ...:48`, `no removed name has a hit`.
- Green at 75c1fe2: `exit=0`, `ok   no removed name has a hit`, `all share-cleanup cases pass`.
- Failure case, run by hand: I planted `src/zz-planted-share-cleanup.ts` importing `visibleSetlists`. Result: `exit=1`, `FAIL visibleSetlists: 2 hit(s) at src/zz-planted-share-cleanup.ts:1, ...:2`. With the file removed: `exit=0`.

### Old vs new (no behavior change)

1. Built app, byte for byte: I built with the build id pinned (`MLS_BUILD_ID=share-cleanup-pinned`; the default id hashes the source, so it changes on any edit). The 34742ca model file and the 75c1fe2 model file gave the same dist: `DIST-BYTE-IDENTICAL 101 files` (md5 of every file under dist/, including sw.js and index.html). The removed names were already tree-shaken out of the bundle.
2. Screens, `reports/share-cleanup/old-vs-new.log`, made by `reports/share-cleanup/old-vs-new.ts` (one run, not a check case). The base tree came from `git archive 34742ca` into temp, and the head was this worktree. Each tree got a fresh local Worker (scripts/api-session.ts) and a signed-up player with a band of 3 songs and a setlist. Four screens: Setlists, the band page, Plan a gig and a song (#/song/1). Each at 360, 390, 768, 1024 and 1280 px, in `data-theme` day and stage. Per screen it compares relations: the visible elements in order (tag, classes, own text), each box as a share of the viewport width, colors, and no sideways overflow. Result: `all 40 screens match the base`, exit 0. Every screenshot hash is equal too (`png ... (equal)` on all 40 lines). The PNGs stayed in temp (80 files) and are not committed.

### Feature map

`node --experimental-strip-types scripts/feature-map.ts` ran twice, and the outputs are byte-equal (`cmp` silent, both sha256 `f14c30d6e11e32f8...`). It reports `14 routes, 96 lines`. The diff from the committed map is 28 lines: the band route lost `setlists` from `?s=`, and control counts moved for screens changed since the map was last written. One thing for whoever owns scripts/feature-map.ts: it prints the `setlists` route's address as `#/band/:mark/setlists`, not `#/setlists`. That reads like the generator picking the legacy band-setlists mark form (src/route.ts:72). This file does not own the generator, so the map is committed as generated.

### Other checks (Windows laptop, Edge)

| Command | Exit |
|---|---|
| `npm run build` | 0 |
| `npm run check:band-library` | 0 (`check:band-library passed`) |
| `npm run check:one-copy` | 0 (`all passed`; two pre-existing WATCH lines, check-account-delete and check-usage-limits unregistered, EC-79) |
| `npm run check:setlist-code` | 0 |
| `npm run check:setlist-song-length` | 0 |
| `npm run check:list-rows` | 0 |
| `npm run check:ux-band-page` | 0 |
| `npm run check:shared-setlists` | 0 |

The WATCH checks were not run one by one, because the built app is byte-identical to the base: no screen, route or call can differ.

## Lint (package.json has no `lint` script)

`npm run lint:report` (watch-only, always exits 0) on the final tree reads `lint: 0 errors, 0 warnings; format: 2 files differ`. The 2 files already fail Prettier at the base, and this cook formats neither:

| File | Prettier at 34742ca | Why not reformatted |
|---|---|---|
| package.json | exit 1 (PowerShell JSON layout, `&`) | The brief allows one line. |
| src/band-library-model.ts | exit 1 (whole file at a wider print width) | Only deletions here; reformatting rewrites every line. |

`npx eslint` on scripts/check-share-cleanup.ts, src/band-library-model.ts and reports/share-cleanup/old-vs-new.ts: clean. `prettier --check` passes for both new .ts files.

## Rule flips

None. No existing check was edited or re-pinned.

## QUESTIONS

None. No REPIN-NEEDED.

## Notes

- `node_modules` in this worktree is a junction to `wt-mls-aie-feature-map/node_modules` (same package-lock.json, CR-stripped compare). It is gitignored.
- EDGE-CASES row ready to paste: `reports/share-cleanup/EDGE-CASES-row.md` (EC-156; re-check the number before pasting).
- Nothing pushed. No deploy and no remote wrangler: the Worker ran only locally, inside the check harness.

## Evidence

| Objective | One proof | Result |
|---|---|---|
| dead code gone | check:share-cleanup "no removed name has a hit" | `ok   no removed name has a hit`, exit 0 at 75c1fe2 (red by name at 8bea33d; planted use red, removed green) |
| no behavior change | old-vs-new log in reports/share-cleanup/ | `old-vs-new.log`: `all 40 screens match the base`, exit 0; dist byte-identical, 101 files, with a pinned build id |
| map current | docs/FEATURE-MAP.md, two runs byte-equal | committed 787e6cb; two runs `cmp` equal, sha256 f14c30d6e11e32f8... |
| other checks hold | check:band-library, check:one-copy, build exit 0 | exit 0 / exit 0 / exit 0 (plus setlist-code, setlist-song-length, list-rows, ux-band-page and shared-setlists, all exit 0) |
