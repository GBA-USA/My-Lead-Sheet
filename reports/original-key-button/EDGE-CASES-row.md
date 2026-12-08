# Ready-to-paste EDGE-CASES row (original-key-button)

The PATH JAIL lets this cook write only its worktree, temp and `cooks\reports`, so it cannot append to
`cooks/EDGE-CASES.md`. The last row there is EC-105. Paste the row below as the next free id (EC-106 if nothing else
lands first).

| EC-106 | Key readout long-press (Dec 8, 2026, cook/original-key-button). Three ways the hold could go wrong. (1) Its menu could stay open over the chart, because the chart takes its own taps and sends no click. (2) Lifting a hold or tapping the readout again could fire the tap's Transpose default as well. (3) The browser's own context menu could take a right-click or the menu key. | KeyMenu closes on a capture-phase pointerdown outside the menu and readout, and on Escape through useEscape. A readout tap while the menu is open only closes it. useHold's context-menu path opens the choice for the menu key, Shift+F10 and right-click. | check:original-key-button: "a 100 ms tap returns to the default −2 and opens no menu", "a 20 px drag on the readout opens nothing", "Escape or a tap outside closes it and the key stays", "menu key opens the choice", "Shift+F10 and a right-click open it too" (red at 07f94c1, green at 5216679) |
