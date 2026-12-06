# Groovist

Groovist is a phone app for chords and lyrics: your songs and your band. The UI, the document title, and the web manifest all say Groovist. This repository is `GBA-USA/My-Lead-Sheet` (the npm package name remains `lead-sheets`).

It is a React single-page app in `src/`, a Cloudflare Worker with two SQLite-backed Durable Objects (Directory and Room) in `worker/`, and executable checks in `scripts/`. A first visit copies the seed library from `data/library.json` into this browser (current key `leadSheetsLibraryV2`; the earlier `leadSheetsLibrary` key is still migrated). Signed-in players can also keep an account, friends, and band libraries on the server.

## Run

```bash
npm install
npm run check:data
npm run dev
```

`npm run build` writes a GitHub Pages bundle to `dist/` (`base` is relative, so it works as a project site). The Pages workflow in `.github/workflows/pages.yml` deploys from `main` only. Active development is on `mls-int-20261113`. Default-branch and Pages settings are left unchanged here.

Song links use the hash (`#/song/10`), so they load from the same page. `public/404.html` sends any other path back to the site root. Pages has to use GitHub Actions as its source (Settings → Pages) before the deploy step can publish.

## What's here

- Songs, setlists, and Live Mode, plus Settings, Messages, bands, and gigs.
- Sticky song header: text size, Screen on, overflow menu, Notes | Nashville, scroll, and the compact transpose strip. Phone width uses three slim rows. At 768px and up the transpose strip joins the notation and scroll row.
- A− / A+ scales the sheet. Signed-in players can add a song, import files, edit lyrics and chords, and keep versions. Edit and Delete are in the ••• menu.
- First visit copies the seed library into this browser. Song id 12, the empty duplicate of id 13, is not in the seed.

The song sheet has a metronome (icon and Settings). Auto-scroll keeps using the stored tempo (90 BPM only when tempo is null) and the scroll percentage. Changing the metronome does not change auto-scroll, and changing the scroll percentage does not change the metronome. A song with `tempo: null` stays unset until you type one.

The original behavior spec, the build plan, the Phase 1 export, and the phone screenshots are in `docs/handoff/`. See `ANALYSIS.md` for the seed-library data check (kept as the Phase 1 seed record) and for what later phases added.
