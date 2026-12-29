# REPIN: live-scroll-sync

Goal: three checks still held the old rule, so CI would go red on a change that was decided. The leader's Scroll now works when the band setting is off. The setting only decides whether a count-in also starts the scroll, and its label says so.

No app code changed in this pass. `src/` and `worker/` differ from `509f8129` only by the merge of `origin/mls-int-20261113` at `c5e1bd31` (merge commit `226001ac`).

## Old and new

### `scripts/check-gig.ts`, the setting-off case (lines 187 to 200)
| | Old | New |
|---|---|---|
| Name | the band's scroll setting is off: charts don't scroll with the leader, the click and page turns still mirror | the band's scroll setting is off: a count-in alone scrolls nothing, the leader's Scroll does, the click and page turns still mirror |
| `scrollStart` | `scroll === "scroll-off"` | taken. `ok(...)` throws if it is refused |
| Scroll at 6000 ms | `p.scroll === null` | version `v-band`, 1.85 plan seconds in. It starts on the bar line at 4150 ms |
| Scroll after the count-in alone | covered by the row above | `counted === null` |
| Click | `p.beat !== null` | unchanged |
| Page turn | `p.section === 2` | unchanged |

### `scripts/check-mirror.ts`, case 11 (lines 827 to 840)
| | Old | New |
|---|---|---|
| Name | 11. with Scroll with the leader off the charts don't scroll but clicks and page turns still mirror | 11. with the band's scroll setting off a count-in alone scrolls nothing, the leader's Scroll runs, and clicks and page turns still mirror |
| `scrollStart` | `refused.refused === "scroll-off"` | taken. `lead(...)` asserts `out.ok` |
| Scroll 5 s later | `p.scroll === null` | 2.85 plan seconds in. It starts on the downbeat at 2150 ms |
| Scroll after the count-in alone | covered by the row above | `null` |
| Click | `p.beat` is set | unchanged |
| Page turn | `p.section === 2` | unchanged |
| `scrollsWithLeader` | false when off, true when on | unchanged |

### `scripts/check-band-settings.ts`, line 131
| | Old | New |
|---|---|---|
| Label in Band settings | `/Scroll with the leader/` | `/A count-in also starts the scroll/` |

Lines 43 and 53 are unchanged. They use the old words only in messages about the stored setting.

## The new pins catch the old rule
In a scratch copy I made `scrollStart` refuse with `scroll-off` again when the setting is off.

| Check | With the old refusal | Without it |
|---|---|---|
| `check:gig` | exit 1. Only the setting-off case is red, with `refused: scroll-off` | exit 0 |
| `check:mirror`, its fake-clock cases only | exit 1. Only case 11 is red | exit 0 |

## Search for other checks
I searched the repo for `scroll-off` and `Scroll with the leader`, and `scripts/` for `scrollWithLeader` and `scrollAlong` as well. No other check asserts the old refusal or the old label, so nothing else was re-pinned.

| Place | What it is | Action |
|---|---|---|
| `scripts/check-gig-plan.ts` 198, 431, 434 | messages about the stored setting | none, and the check was run |
| `scripts/check-ux-gig-view.ts` 188, 308, 337 | messages about which timing a player's own scroll uses | none, and the check was run |
| `scripts/check-mirror.ts` 1270 | the name of an App case with the setting on | none |
| `src/data-kinds.ts` 197 | the words players see about what is stored: "whether Scroll with the leader is on" | none. App text is outside this pass |
| `src/personal-settings-model.ts` 12 | a code comment | none |
| `docs/FEATURE-MAP.md` 31 | the old label in a list of controls | none. Outside this pass |
| `docs/gig-drills.md` 49, 158, 229, 283, 305, 346 to 354 | the drill sheet. **Drill 21 is now wrong.** It tells the band that charts don't scroll and that the leader's scroll is refused | none. Outside this pass, and it needs a follow-up |

## Runs
On merge `226001ac` with the three edits above, on the Windows laptop with headless Edge. Every command exited 0 on its first run. The full logs are in the run folder `My-Lead-Sheet_live-scroll-sync-fix_20261228-225953/tool-logs`.

| Command | Result | Log label |
|---|---|---|
| `npm run build` | exit 0 | `build` |
| `npm run check:gig` | exit 0, 36 ok, 0 FAIL | `check-gig` |
| `npm run check:mirror` | exit 0, 43 ok, 0 FAIL | `mirror-alone` |
| `npm run check:band-settings` | exit 0, 6 ok, 0 FAIL | `check-band-settings` |
| `npm run check:live-scroll-sync` | exit 0, 25 ok, 0 FAIL | `par-live-scroll-sync` |
| `npm run check:live-speed-pill` | exit 0, 14 ok, 0 FAIL | `par-live-speed-pill` |
| `npm run check:song-import` | exit 0, 61 ok, 0 FAIL | `par-song-import` |
| `npm run check:gig-plan` | exit 0, 12 ok, 0 FAIL | `par-gig-plan` |
| `npm run check:ux-gig-view` | exit 0, 18 ok, 0 FAIL | `par-ux-gig-view` |

The `par-` checks ran side by side. `check:mirror` ran alone, because its 8 ms clock limit fails when other checks load the machine.

Main script line from `check:song-import`, against the 287.2 KB cap:

    main script 273.28 KB gzipped, 1.08 KB over the branch point (846987 bytes raw)

The full `npm run verify` was not run. CI on Linux is the gate.
