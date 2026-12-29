# Proposed EDGE-CASES.md rows for live-stage-controls

`cooks/EDGE-CASES.md` isn't in this repo and is outside this cook's files. On Dec 28 2026 another report gave EC-265 as the highest pending id, so take the next free ids and check again before pasting.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-next | A phone that is back in a live gig by itself after a reload has had no tap, so the browser keeps its sound locked and the band's click is silent there for the whole gig. Sound was unlocked only on a phone with "start with song" on. | live-stage-controls: a member's phone showed the beat dot and never clicked. `metronome-view.tsx` now unlocks sound on any tap while on the gig stage. | `check:live-stage-controls` `locked-sound`, in a browser started with no autoplay flag | any cook that starts sound with no tap on that phone |
| EC-next | A question about a role stays open while the role changes. A Leave question answered after this phone was handed the lead would leave the band with no leader, and End answered after the lead was lost gets a 403. | live-stage-controls | `handed-the-lead`, `end-refused`, `end-refused-first` | any confirm whose words depend on who leads |
| EC-next | A button in the open top bar adds height on the smallest phone, and the chart drops under 70% of a 360x740 screen. | live-stage-controls: 69.6% on the first try, 70.7% now | `check:leader-drawer` at 360x740 | any cook that adds a control to the gig's top bar |
| EC-next | `check:one-copy` and `check:edit-cleanup` go red while another check runs a local Worker, because `worker/.wrangler/tmp` holds a file no app code imports. | live-stage-controls, checks run side by side | run those two with no Worker running, or have one-copy skip `.wrangler` | anyone who runs checks in parallel |
