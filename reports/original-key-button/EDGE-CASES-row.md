# Ready-to-paste EDGE-CASES row (original-key-button)

The PATH JAIL lets this cook write only its worktree, temp and `cooks\reports`, so it cannot append to
`cooks/EDGE-CASES.md`. The last row there is EC-105. Paste the row below as the next free id (EC-106 if nothing else
lands first).

| EC-106 | Key readout long-press (Dec 8, 2026, cook/original-key-button). Three ways the hold could go wrong. (1) Its menu could stay open over the chart, because the chart takes its own taps and sends no click. (2) Lifting a hold or tapping the readout again could fire the tap's Transpose default as well. (3) The browser's own context menu could take a right-click or the menu key. | KeyMenu closes on a capture-phase pointerdown outside the menu and readout, and on Escape through useEscape. A readout tap while the menu is open only closes it. useHold's context-menu path opens the choice for the menu key, Shift+F10 and right-click. | check:original-key-button: "a 100 ms tap returns to the default −2 and opens no menu", "a 20 px drag on the readout opens nothing", "Escape or a tap outside closes it and the key stays", "menu key opens the choice", "Shift+F10 and a right-click open it too" (red at 07f94c1, green at 5216679) |

Fix round (Dec 8, 2026, 42e1eb9): paste as the id after the row above (EC-107 if nothing else lands first).

| EC-107 | Original-key fix round (Dec 8, 2026, cook/original-key-button 42e1eb9). The feature passed its own check but broke two repo-wide guards in CI Deep verify. (1) Two literal inline styles in src/controls.tsx tripped check:p5-cleanup C4. (2) A one-line prop in src/App.tsx pushed it past the base line count that check:metronome-start G1 allows. Fixed by the existing `.menu-anchor` class, a `.key-menu button { min-height: 48px }` rule in src/song-controls.css, and the prop sharing a line. Lesson: a feature cook runs check:p5-cleanup and check:metronome-start whenever it touches controls.tsx or App.tsx. | check:p5-cleanup, check:metronome-start, check:original-key-button (mutant without the CSS rule: 173 x 44, red) |
