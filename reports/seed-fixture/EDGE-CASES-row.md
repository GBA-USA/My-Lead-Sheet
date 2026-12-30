# Proposed EDGE-CASES.md rows for seed-fixture

`C:\Users\guard\cooks\EDGE-CASES.md` is outside this cook's write jail, so the CoS pastes these. On Dec 30 the last id in that file was EC-262, and add-songs-az proposed EC-263 to EC-265. Check the ids before pasting.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-266 | A test that stores a library before the app loads changes what a new phone is. The app reads "no library" as brand new and then requires an account, so an early library alone turns the sign-in wall off. | `src/account.tsx` `required`, `scripts/app-page.ts` `seedLibrary` | `check:seed-fixture` "an empty browser holds the library before the app loads", which compares every stored key with a phone the helper never touched | A change that seeds browser storage before the app runs |
| EC-267 | A stored seed song whose `seedPrints` entry still matches counts as an untouched built-in. A build that no longer bundles that song drops it on the next launch. | `src/storage.ts` `mergeSeed` | In the starter-songs-swap cook: a phone holding today's 15 untouched songs opens the new build, and the result is the one Terry chose | A change that removes or renumbers bundled songs |
| EC-268 | Three new browser profiles started together open IndexedDB slowly, and the app draws nothing until it opens. A first screen took 9 to 12 s, against 1.2 to 1.5 s for one browser. | `check:seed-fixture` on the laptop, 15 s wait | `check:seed-fixture` opens one browser at a time | A check that opens more than one site |
