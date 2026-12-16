checks: 179; open the app: 146; never sign in: 35; sign in on the sign-in screen: 76; sign in by API, cookie or mark only: 35; never open the app: 33
  opens by app-page: 95 (never sign in: 7)
  opens by chrome: 40 (never sign in: 21)
  opens by headless: 3 (never sign in: 0)
  opens by metronome-page: 0 (never sign in: 0)
  opens by own Chrome: 2 (never sign in: 2)
  opens by fake-dom: 5 (never sign in: 4)
  opens by server render: 1 (never sign in: 1)

| Check | Opens the app by | Signs in | Start | The grep line |
|---|---|---|---|---|
| check:a11y-basics | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-a11y-basics.ts:143 `await app.signUp("Sam Rivera");` |
| check:account-delete | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-account-delete.ts:315 `await click("New here? Create an account");` |
| check:account-signout-handles | app-page | yes (sheet, api, preview) | starts signed out, signs in on the sign-in screen | scripts/check-account-signout-handles.ts:131 `await app.click("Sign in with a password");` |
| check:account | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-account.ts:77 `check((await sheetButtons()).includes("Sign in with Face ID or fingerprint"), "Sign in offers Face ID or finge` |
| check:backup-on-hide | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-backup-on-hide.ts:106 `localStorage.setItem("leadSheetsSignedIn", ${js(USER)});` |
| check:backup | chrome | yes (api) | signs in by API, cookie or mark | scripts/check-backup.ts:132 `const a = new Device(new Phone(base), iphone);` |
| check:band-chart-room | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-band-chart-room.ts:156 `localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:band-dead-ends | app-page | yes (sheet, api, preview) | starts signed out, signs in on the sign-in screen | scripts/check-band-dead-ends.ts:122 `await app.signUp(name);` |
| check:band-library | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-band-library.ts:226 `await app.signUp("Sam Rivera");` |
| check:band-move | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-band-move.ts:224 `await app.signUp("Sam Rivera");` |
| check:band-settings | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-band-settings.ts:111 `await app.signUp("Sam Rivera");` |
| check:band-song-dupes | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-band-song-dupes.ts:120 `await app.signUp("Sam Rivera");` |
| check:band-status | app-page | yes (api) | signs in by API, cookie or mark | scripts/check-band-status.ts:295 `const terry = await passwordPlayer(base, TEST_ORIGIN, "Terry Bass", "terrybass");` |
| check:bands | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-bands.ts:224 `await app.click("New here? Create an account");` |
| check:bar | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-bar.ts:5 `import { openSite } from "./chrome.ts";` |
| check:beat-red | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-beat-red.ts:3 `import { settle } from "./app-page.ts";` |
| check:bpm | fake-dom | no | never signs in | 0 sign-in lines; opens at scripts/check-bpm.ts:6 `import { fakeDom, type FakeElement } from "./fake-dom.ts";` |
| check:build-once | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-build-once.ts:324 `const one = await withEnv({ MLS_BUILD_CACHE: undefined, VITE_GROOVIST_TEST: undefined }, () => chrome!.openSit` |
| check:chat-songs | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-chat-songs.ts:191 `await app.signUp("Sam Rivera");` |
| check:chat | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-chat.ts:301 `await app.signUp("Sam Rivera");` |
| check:chord-edit | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-chord-edit.ts:254 `if (path === "/api/auth/config") {` |
| check:chordpro-phone | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-chordpro-phone.ts:825 `await appUi.signUp("Sam Rivera");` |
| check:chords | own Chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-chords.ts:12 `const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";` |
| check:codes | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-codes.ts:237 `await app.signUp("Sam Rivera");` |
| check:delete-account-wipe | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-delete-account-wipe.ts:283 `await page.signUp(name);` |
| check:delete-tap-through | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-delete-tap-through.ts:3 `import { openSite, type Site } from "./chrome.ts";` |
| check:display-name-clean | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-display-name-clean.ts:317 `await app.signUp("Sam Rivera");` |
| check:e2e-walks | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-e2e-walks.ts:108 `/** Settings, Sign in, Sign in with a password, the @name and password, Sign in: the route `check:password` us` |
| check:edit-cleanup | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-edit-cleanup.ts:12 `import { appPage, settle } from "./app-page.ts";` |
| check:existing-song-cancel | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-existing-song-cancel.ts:227 `await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);` |
| check:fanout | app-page | yes (api) | signs in by API, cookie or mark | scripts/check-fanout.ts:935 `const lee = await passwordPlayer(base, origin, "Lee Leader", "leeleader");` |
| check:file-urls | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-file-urls.ts:158 `{ what: "a kept URL read as .pathname", source: ['const root = new URL("..", import.meta.url);', 'const site =` |
| check:friends | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-friends.ts:162 `await app.signUp("Sam Rivera");` |
| check:gig-check-in | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-gig-check-in.ts:617 `await app.click("Sign in with a password");` |
| check:gig-corners | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-gig-corners.ts:172 `if (cfg.me) localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:gig-date-display | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-gig-date-display.ts:395 `await app.signUp("Sam Rivera");` |
| check:gig-date-window | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-gig-date-window.ts:380 `await app.signUp("Sam Rivera");` |
| check:gig-end-first-open | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-gig-end-first-open.ts:91 `const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");` |
| check:gig-pack-band | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-gig-pack-band.ts:336 `await app.signUp("Sam Rivera");` |
| check:gig-plan-record | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-gig-plan-record.ts:252 `await app.pick("Sign in");` |
| check:gig-plan | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-gig-plan.ts:210 `await app.signUp("Sam Rivera");` |
| check:gig-songs | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-gig-songs.ts:228 `await app.signUp("Sam Rivera");` |
| check:google | chrome | yes (api) | signs in by API, cookie or mark | scripts/check-google.ts:8 `const CALLBACK_PATH = "/api/auth/google/callback";` |
| check:guest-pass-cap | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-guest-pass-cap.ts:130 `const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");` |
| check:guest-pass-revoke | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-guest-pass-revoke.ts:154 `if (path === "/api/auth/config") return send(200, { google: false, password: false, previewOpen: false });` |
| check:guest | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-guest.ts:539 `await app.click("New here? Create an account", signInSheet);` |
| check:headers | own Chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-headers.ts:11 `const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";` |
| check:headless-driver | headless | yes (mark) | signs in by API, cookie or mark | scripts/check-headless-driver.ts:517 `await headless!.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)}); true`);` |
| check:headless-edit | headless | yes (mark) | signs in by API, cookie or mark | scripts/check-headless-edit.ts:136 `localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)});` |
| check:headless-text-size | headless | yes (mark) | signs in by API, cookie or mark | scripts/check-headless-text-size.ts:115 `if (${js(who?.userId ?? null)} === null) localStorage.removeItem("leadSheetsSignedIn");` |
| check:heard | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-heard.ts:6 `import { openSite } from "./chrome.ts";` |
| check:hold-band-songs | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-band-songs.ts:197 `await app.signUp("Sam Rivera");` |
| check:hold-members | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-members.ts:186 `await app.signUp("Sam Rivera");` |
| check:hold-my-songs | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-my-songs.ts:307 `await app.signUp("Sam Rivera");` |
| check:hold-setlists | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-setlists.ts:268 `await app.signUp("Sam Rivera");` |
| check:hold-tip | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-tip.ts:411 `await app.signUp("Sam Rivera");` |
| check:import-setlist | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-import-setlist.ts:423 `await app.signUp("Sam Rivera");` |
| check:join-links | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-join-links.ts:230 `await app.click("New here? Create an account", signInSheet);` |
| check:leader-drawer | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-leader-drawer.ts:167 `localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:learn-file | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-learn-file.ts:12 `import { openSite } from "./chrome.ts";` |
| check:learn | fake-dom | no | never signs in | 0 sign-in lines; opens at scripts/check-learn.ts:6 `import { fakeDom, type FakeElement } from "./fake-dom.ts";` |
| check:learned | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-learned.ts:6 `import { openSite } from "./chrome.ts";` |
| check:library-consistency | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-library-consistency.ts:366 `await page.signUp("Al Bass");` |
| check:links | app-page | yes (api) | signs in by API, cookie or mark | scripts/check-links.ts:380 `const lee = await passwordPlayer(base, origin, "Lee Leader", "leeleader");` |
| check:list-rows | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-list-rows.ts:268 `await app.signUp("Sam Rivera");` |
| check:look-ahead | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-look-ahead.ts:5 `import { openSite } from "./chrome.ts";` |
| check:lyric-edit | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-lyric-edit.ts:529 `await page.pick("Sign in");` |
| check:member-confirms | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-member-confirms.ts:152 `await app.signUp("Sam Rivera");` |
| check:metronome-icon | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-metronome-icon.ts:902 `localStorage.setItem("leadSheetsSignedIn", "u_check");` |
| check:metronome-start | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-metronome-start.ts:506 `await app.signUp("Ada Alto");` |
| check:metronome | fake-dom | no | never signs in | 0 sign-in lines; opens at scripts/check-metronome.ts:6 `import { fakeDom, type FakeElement } from "./fake-dom.ts";` |
| check:mirror | app-page | yes (api) | signs in by API, cookie or mark | scripts/check-mirror.ts:224 `const terry = await passwordPlayer(base, origin, "Terry", "terrylead");` |
| check:my-songs-per-account | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-my-songs-per-account.ts:533 `await page.signUp("Al Bass Two");` |
| check:new-song-draft | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-new-song-draft.ts:287 `if (path === "/api/auth/sign-out") {` |
| check:new-song | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-new-song.ts:631 `await page.signUp("Pat Bass");` |
| check:offline | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-offline.ts:8 `import { openSite } from "./chrome.ts";` |
| check:original-key-button | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-original-key-button.ts:472 `const terry = await passwordPlayer(api.base, origin, "Terry Keys", "terrykeys");` |
| check:p4-pins | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-p4-pins.ts:177 `if (cfg.me) localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:password | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-password.ts:306 `// the ways this server offers, or a player sees it, and taps it, with no Sign in with a password.` |
| check:phone-layout | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-phone-layout.ts:176 `await app.signUp("Lee Long");` |
| check:privacy | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-privacy.ts:9 `import { openSite } from "./chrome.ts";` |
| check:removed-member-code | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-removed-member-code.ts:157 `await app.signUp("Sam Rivera");` |
| check:routes | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-routes.ts:541 `same(await page.evaluate("localStorage.getItem('leadSheetsSignedIn')"), null, "this phone is signed out");` |
| check:save-model | fake-dom | yes (mark) | signs in by API, cookie or mark | scripts/check-save-model.ts:28 `const MARK_KEY = "leadSheetsSignedIn";` |
| check:save-on-exit | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-save-on-exit.ts:277 `await tap("Sign in with a password", sheet);` |
| check:saved-links | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-saved-links.ts:697 `await app.signUp("Sam Rivera");` |
| check:screens | server render | no | never signs in | 0 sign-in lines; opens at scripts/check-screens.ts:24 `export const renderApp = () => renderToStaticMarkup(createElement(App));` |
| check:scroll-sync | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-scroll-sync.ts:20 `import { openSite } from "./chrome.ts";` |
| check:search | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-search.ts:205 `await app.signUp("Sam Rivera");` |
| check:security-headers | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-security-headers.ts:459 `await app.click("New here? Create an account", signInSheet);` |
| check:seed-and-labels | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-seed-and-labels.ts:7 `import { appPage, settle } from "./app-page.ts";` |
| check:send-song | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-send-song.ts:235 `await app.signUp("Sam Rivera");` |
| check:session-probe | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-session-probe.ts:65 `const MARK = "leadSheetsSignedIn";` |
| check:session-recover | app-page | yes (sheet, mark) | starts signed out, signs in on the sign-in screen | scripts/check-session-recover.ts:344 `await app.pick("Sign in");` |
| check:setlist-band-refs | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-setlist-band-refs.ts:156 `await app.signUp("Sam Rivera");` |
| check:setlist-builder | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-setlist-builder.ts:1567 `await app.signUp("Sam Builder");` |
| check:setlist-code | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-setlist-code.ts:185 `await app.click("New here? Create an account");` |
| check:setlist-song-length | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-setlist-song-length.ts:3 `import { openSite } from "./chrome.ts";` |
| check:setlist-tap-guard | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-setlist-tap-guard.ts:475 `localStorage.setItem("leadSheetsSignedIn", ${js(TEST_ACCOUNT.userId)});` |
| check:settings-panel | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-settings-panel.ts:970 `await tap(`__p5.button(${SHEET}, "Sign in with a password")`, "Sign in with a password");` |
| check:settle | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-settle.ts:16 `import { openSite, type Site } from "./chrome.ts";` |
| check:share-follow | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-share-follow.ts:1301 `await app.signUp("Sam Rivera");` |
| check:share-revoke-friend | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-share-revoke-friend.ts:642 `await app.signUp("Sam Rivera");` |
| check:share-revoke | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-share-revoke.ts:565 `await app.signUp("Mike Keys");` |
| check:shared-by-me | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-shared-by-me.ts:84 `await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}` |
| check:shared-setlists | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-shared-setlists.ts:454 `await app.signUp("Sam Rivera");` |
| check:sheet-double-tap | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-sheet-double-tap.ts:6 `import { openSite, type Site } from "./chrome.ts";` |
| check:sheet-keyboard-resize | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-sheet-keyboard-resize.ts:7 `import { openSite, type Site } from "./chrome.ts";` |
| check:song-editor-focus | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-song-editor-focus.ts:244 `await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);` |
| check:song-import | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-song-import.ts:1771 `await app.pick("Sign in");` |
| check:song-info | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-song-info.ts:675 `await app.signUp("Sam Rivera");` |
| check:song-notes | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-song-notes.ts:366 `await app.signUp("Sam Rivera");` |
| check:song-paste | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-song-paste.ts:1470 `await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);` |
| check:song-search | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-song-search.ts:1423 `const [bea, pat, cal] = [await passwordPlayer(apiUrl, TEST_ORIGIN, "Bea", "bea"), await passwordPlayer(apiUrl,` |
| check:song-start | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-song-start.ts:8 `import { appPage } from "./app-page.ts";` |
| check:song-text-size | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-song-text-size.ts:267 `await app.pick("Sign in");` |
| check:songs-signed-out-prompt | app-page | yes (sheet, mark) | starts signed out, signs in on the sign-in screen | scripts/check-songs-signed-out-prompt.ts:160 `assert.ok((await app.texts(".account-sheet button")).includes("New here? Create an account"), "the usual sign-` |
| check:stage | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-stage.ts:151 `if (cfg.me) localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:sync-rating | chrome | yes (api) | signs in by API, cookie or mark | scripts/check-sync-rating.ts:477 `const lee = await passwordPlayer(base, origin, "Lee Leader", "leeleader");` |
| check:tab-retire | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-tab-retire.ts:160 `await app.signUp("Pat Page");` |
| check:teach-screen | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-teach-screen.ts:3 `import { openSite } from "./chrome.ts";` |
| check:teach | fake-dom | no | never signs in | 0 sign-in lines; opens at scripts/check-teach.ts:6 `import { fakeDom, type FakeElement } from "./fake-dom.ts";` |
| check:text-default | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-text-default.ts:6 `import { appPage, settle } from "./app-page.ts";` |
| check:theme-river-chip | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-theme-river-chip.ts:9 `import { openSite } from "./chrome.ts";` |
| check:theme-river | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-theme-river.ts:4 `import { openSite } from "./chrome.ts";` |
| check:unsaved-edit-guard | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-unsaved-edit-guard.ts:185 `await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);` |
| check:update-now | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-update-now.ts:357 `await evaluate(`fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json", "` |
| check:ux-band-page | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-band-page.ts:185 `await app.signUp("Sam Rivera");` |
| check:ux-band-status | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-band-status.ts:141 `await app.signUp("Sam Rivera");` |
| check:ux-chat-rooms | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-chat-rooms.ts:184 `await app.signUp("Sam Rivera");` |
| check:ux-chords-only | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-ux-chords-only.ts:10 `import { openSite } from "./chrome.ts";` |
| check:ux-collapse-everywhere | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-collapse-everywhere.ts:201 `await app.signUp("Sam Rivera");` |
| check:ux-datamuse-fix | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-ux-datamuse-fix.ts:6 `import { openSite } from "./chrome.ts";` |
| check:ux-gig-view | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-gig-view.ts:191 `await app.signUp("Sam Rivera");` |
| check:ux-invite-links | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-invite-links.ts:115 `await app.click("New here? Create an account", signInSheet);` |
| check:ux-layout-fix | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-layout-fix.ts:206 `await app.signUp("Sam Rivera");` |
| check:ux-metronome-sheet | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-ux-metronome-sheet.ts:676 `await app.signUp(name);` |
| check:ux-passkey-msg-fix | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-passkey-msg-fix.ts:10 `const PASSKEY = "Sign in with Face ID or fingerprint";` |
| check:ux-plan-gig-route | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-plan-gig-route.ts:189 `await app.signUp("Sam Rivera");` |
| check:ux-preview-entry | app-page | yes (sheet, api, preview) | starts signed out, signs in on the sign-in screen | scripts/check-ux-preview-entry.ts:55 `const hit = prompts.reduce((text, words) => text.split(words).join(""), document.body?.innerText ?? "").match(` |
| check:ux-sheet-controls-save | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-ux-sheet-controls-save.ts:207 `const player = await passwordPlayer(base, origin, name, handle);` |
| check:ux-shell-settings | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-shell-settings.ts:267 `await tap("Sign in with a password", SHEET);` |
| check:ux-theme-sweep | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-ux-theme-sweep.ts:547 `await app.signUp("Sam Rivera");` |
| check:ux-theme-tokens | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-ux-theme-tokens.ts:4 `import { openSite } from "./chrome.ts";` |
| check:version-pill | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-version-pill.ts:10 `import { appPage, settle } from "./app-page.ts";` |
| check:view-pill | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-view-pill.ts:7 `import { appPage } from "./app-page.ts";` |
