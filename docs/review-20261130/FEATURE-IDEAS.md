# Feature ideas — 30 Nov 2026

Written from the app on `mls-int-20261113` at `a286699` (Groovist, repo My-Lead-Sheet). Sources are the code under `src/` and `worker/`, `CLAUDE.md`, `LEGAL-TODO.md`, `SQL-TODO.md`, `docs/handoff/`, `docs/PLAN-*.md`, `docs/cooks/`, `docs/gig-drills.md`, and `docs/sync-results.md`. No app code was changed. No market numbers are used. Counts below are things the repo itself records.

This list is for the owner and his bandmate to pick a direction. The owner the handoff describes is a bass player who learns songs, plays worship sets and covers, and reads the chart from a phone on a stand. The app he has now is also a band app: accounts, friends, a shared band book, chat, planned gigs, a live follow, and a guest pass.

Rank is "what is worth doing next for that use," with the smallest safe step named inside each idea. A low rank can still be a long cook. The vibe-cook line is separate.

## What the app already does

A player can keep **My Songs** and **setlists** on the phone, offline after the first load, and back them up to an account (passkey, password, or Google). A sheet is chords over the words they land on. The player can transpose, switch **Notes** and **Nashville**, change text size per song, and pick a look: Stage, Day, two colorblind-safe looks, or high contrast. **Screen on** asks the phone to stay awake.

**Auto-scroll** uses the song's tempo and length, or a timing the player taught by tapping or that **Learn this song** heard from the mic or from an audio file. The metronome has a click, a beat dot, a nudge for a late Bluetooth speaker, and a low-battery mark on browsers that report the battery (the code notes that iPhone and iPad Safari do not). Changing the metronome does not change the stored tempo or the scroll. Songs are stored as **ChordPro** text. The old bass-note table is gone. Song info (feel, how to play, at a glance, practice tip, key and tempo notes, band notes) sits behind one row so the chart can start high.

Songs come in by **Find a song** (MusicBrainz: title, artist, length; the chart is often empty), by **paste**, or by **Import files**. Import reads text, HTML, RTF, and Word on the phone, including a zip of those. The PDF, photo, and MusicXML readers are named and are `null`. A capo chart is rewritten to the sounding key, because the paste code treats a bass as having no capo. A guitar-shapes view exists in the paste step, then the saved sheet is the sounding one.

**Friends** are a request the other person accepts, or a link the sender already approved. A **band** has songs, setlists (setlists can have tags; songs cannot), chat, members, and gigs. Sharing is by id and lineage. Two people may own the same chart. The server does not decide "same song" by comparing the words.

**Plan a gig** stores the day, start, call time, venue, address, notes, lineup, leader, backup, and how the phones connect. A gig and a rehearsal use the same form. The lineup downloads a **gig pack** and can play it with no signal. On stage the leader holds Next, Prev, and Stop for half a second before the band moves. A follower can drag ahead and the chart glides back. Routes are Wi-Fi link, over the internet with free STUN only, and through the server. There is no paid relay. **Scroll with the leader** is a band setting. The pack has a place for the band's timing on each song. The Worker always fills that place with nothing. The comment in `worker/room-gig.ts` says it stays empty until the band can share timing. The phone will follow that timing when the pack has it and scroll-with-leader is on.

A **guest pass** is for one gig, claimed by one account, for tonight, a week, or a date, with chat and setlists optional. The app tells the admin that a phone which never opens the app again keeps its copy, and that a screenshot cannot be recalled. During a live gig the leader can see who is connected and who is on an old build. The 24 field drills in `docs/gig-drills.md` and every row of `docs/sync-results.md` are still blank.

Legal checklist still open: an age step on account creation, and a DMCA designated agent (named, not filed). The handoff's rule still holds: each player and each band keeps a private locker. There is no pooled library.

## How to read a row

**Who.** Solo player, band leader, band member, or teacher. One idea can be more than one.

**Size.** Counted by files and by whether the server has to change, not by how the screen feels.

- **S** — a few phone files. No new server route. No new field on a song the backup or the band stores.
- **M** — a screen plus one stored field, or one Worker route. On the order of five to twelve files.
- **L** — the gig pack, the live scroll, sign-in, or both the phone and the Worker change what a song is.

**Risk.** Live sync, data, legal, cost. "Low" means a mistake stays on one phone.

**Vibe cook.** A short cook that copies a screen already in the app, adds one check, and needs no new library and no owner decision. **Yes**, **After a yes-no**, or **No**.

## Top 5

These five are the directions. The other twenty-seven are options inside the themes, or the same ideas cut smaller.

1. **The timing the band agreed on** (idea 1). The phone already scrolls a pack's `bandTiming` when scroll-with-leader is on. The server always sends `null`, and `check:gig-plan` asserts that. Taught timings and learned timings exist, and a player can already attach them when sending one song to one friend. The band pack does not carry them. This is the hole between "I taught the chorus" and "Sunday we all scroll the same chorus." It is not a vibe cook. It touches the pack every phone plays from.
2. **The root the bass plays** (idea 2). The handoff's sheet was built around a bass-note table. ChordPro storage removed that table, and `src/types.ts` says not to add a second stored model. Nashville math is still in `src/music.ts`. A computed root under the chord, drawn and never saved, gives the owner the line he used to read, and leaves the stored song as ChordPro. Small, and safe to cook.
3. **A PDF that already has real text** (idea 3). Import files, the review list, and Save already exist. `READERS.pdf` is `null`. `docs/PLAN-bulk-import.md` measured text PDFs on one made-up chart (27 of 27 chords on the right letter for monospace and for a chord-site layout; 21 of 27 for a proportional line, recovered when letter widths were measured). That cook needs the owner to allow one PDF library. It does not need a chord site, a model, or a per-page bill. Photos are a different project; see Do not build.
4. **Jump to the chorus while practicing** (idea 4). Gig follow can put a chart section at the top of the sheet (`turnTo` in `src/stage-bar.tsx`, sections are `.chart-section`). A song open from My Songs has no section list. Worship charts are long. The player on a stand should tap Chorus and land there, on this phone only, with no message to the band.
5. **The key this set actually plays** (idea 5). Transpose is a personal default plus a per-song version on the phone that saved it. The gig pack does not carry "we do this one down two." On stage, one singer's key change does not move anyone else's chart, because the only things a gig imposes are the route and scroll-with-leader (`src/personal-settings-model.ts`). Putting the set's key in the pack, before the gig, is the band version of transpose. Doing it as a live message during the song is a different and worse idea.

If the next session has to be a vibe cook, do idea 2 or idea 4. If the next session is the band direction, do idea 1, and keep it to "the pack carries a timing the leader already saved," with the live clock left alone.

## Charts onto the phone

### 1. The timing the band agreed on

**You get.** The leader saves a taught or learned timing on a band song. The next gig pack includes it. With scroll-with-leader on, every phone scrolls that timing. With it off, each phone keeps its own, as today.

**Who.** Band leader, band member.

**Size.** L. `worker/room-gig.ts` (the `bandTiming: null` line and the pack builder), the band song screen, the version list in `src/song-version.ts` and `src/teach.tsx`, and the pack type in `src/gig-pack.ts`. The phone's follow path in `src/App.tsx` already reads the field.

**Risk.** Data and live scroll. A bad timing moves every phone that downloaded the pack. Ship it only for packs downloaded before Start, so a mid-song edit is not a live message. Old packs have `null` and must keep working. Do not hash "same timing" by comparing the chart text.

**Builds on.** Scroll versions, send-song's version list (`src/send-song-model.ts` already moves versions to one friend), gig pack, scroll-with-leader.

**Vibe cook.** No.

### 2. The root the bass plays

**You get.** Under each chord, the root to play, and the Nashville number, worked out from the chord and the key. Transpose moves it. It is not stored, not shared, and not a second copy of the chart. Slash chords show the bass note the slash names.

**Who.** Solo player. Useful to a band member who plays bass while the guitarist reads the chord names.

**Size.** S. Drawing lives in `src/sheet.tsx`. The math should call what `src/music.ts` already does for Nashville. A personal on/off sits next to Notes | Nashville in `src/personal-settings.tsx`.

**Risk.** Low, if nothing is written into the song. A wrong root on an odd chord is a display bug, which `check:chords` and `check:music` will catch if the cook adds cases. Do not revive a `bassNotes` field. The ChordPro plan removed it so one text stays the song.

**Builds on.** `displayChordLine`, Nashville mode, personal defaults.

**Vibe cook.** Yes.

### 3. A PDF that already has real text

**You get.** Drop a PDF from a chord site or from Word into Import files. The same review list as a text file: Looks good, Check this, or Couldn't read. Save puts an ordinary song on the phone. A scan with no text says it needs a person, and is not sent anywhere.

**Who.** Solo player, band leader.

**Size.** M. `src/import-read.ts` (the null PDF reader), `src/song-import.ts`, and the import screen. The plan's cook also adds a library, which `CLAUDE.md` otherwise forbids, so the cook has to be allowed to add that one library and no others.

**Risk.** Data. The plan's own numbers say a proportional font drifts along a long line. The row should say Check this when the two readings disagree. Legal: the file is one the player already has; the phone does not fetch it. Cost: none. No new server route.

**Builds on.** Import files, `readPaste` in `src/song-paste.ts`. Plan: `docs/PLAN-bulk-import.md` cook `bulk-import-pdf`, which waits on the text-import cook (that part is in the app) and on decision D1.

**Vibe cook.** After a yes-no: allow the PDF library named in that plan.

### 4. Jump to the chorus while practicing

**You get.** A row of the song's section names. Tap one and that section sits at the top. Auto-scroll, if it is running, continues from there or stops, and the cook should pick one and test it. Nothing is sent.

**Who.** Solo player, teacher.

**Size.** S. The sections are already `section.chart-section` in `src/sheet.tsx`. The scroll math is `turnTo` in `src/stage-bar.tsx`. The practice sheet must not call the gig `send`.

**Risk.** Low, as long as the tap does not also pause scroll by accident. Song info already stops the pointer so a tap can happen while the chart moves. Copy that. On a gig sheet, this list must not look like a band move. Leave the gig bar alone in the first cook.

**Builds on.** Chart sections, `#sheet-scroll`.

**Vibe cook.** Yes.

### 5. The key this set actually plays

**You get.** On the gig's song list, each song shows the key the band will play, which can differ from the chart's key. That choice is in the pack. Every phone opens the song already transposed. A player can still nudge for the night on their own phone if the product rule stays "personal transpose wins for this phone," and the cook should say which rule it picked.

**Who.** Band leader, band member.

**Size.** M, close to L. The gig song editor (`src/gig-songs.tsx`), the pack, and the open-song transpose in `src/App.tsx`. Stored on the gig, not inside the band's ChordPro, so the library chart stays in the original key.

**Risk.** Data. Old packs have no per-song key and must open at the chart key. Do not send a transpose as a live message in this cook. Two phones on one account already share personal defaults; this must be the gig's key, not one phone's.

**Builds on.** Gig song order, transpose, pack download.

**Vibe cook.** No.

### 6. Two tempos in one song, without listening to a file

**You get.** For a song the library already flags as two speeds (Take Me Out is tempo blank on purpose, with the two speeds in the tempo note), the player marks "verse at this speed, chorus at this speed" by section. The metronome and a taught scroll follow the section. The song's stored tempo can stay blank.

**Who.** Solo player, band leader.

**Size.** M. Section list from idea 4, plus the tempo map that learned versions already store (`Tempo[]` in `src/scroll-timing.ts`, followed by `useFollowTempo` in `src/teach.tsx`).

**Risk.** The metronome and the scroll are separate on purpose: a performance speed is not written back onto the song. This idea writes a version, which is the path that already may hold a tempo map. It must not silently change auto-scroll's even pace for people who never made the version.

**Builds on.** Tempo notes, scroll versions, the learned tempo map.

**Vibe cook.** After a yes-no: confirm a version is allowed to own two speeds while the song's tempo stays null.

### 7. The charts that still have no words

**You get.** One list of songs whose chart is empty or has no lyric line. Each row offers the three things the empty sheet already offers: find chords on the web, paste, or Learn this song.

**Who.** Solo player, band leader.

**Size.** S. `src/song-start.tsx` already knows "no words yet." `src/library-lists.tsx` is the list.

**Risk.** Low. The web button opens a search the player runs in the browser. It does not fetch a chart. Do not add Grab here; that is idea 27.

**Builds on.** Song search start panel, library list.

**Vibe cook.** Yes.

### 8. Open the venue from the address line

**You get.** The address on the gig card is a button that opens the phone's maps app with that text. No map is drawn inside Groovist. No geocoding call.

**Who.** Band leader, band member.

**Size.** S. The address is already rendered in `src/gig-plan.tsx`.

**Risk.** Low. The link is the player's tap to their own maps app. Do not call a maps service from the Worker. If the privacy page would have to mention a new host, the cook used the wrong design.

**Builds on.** Gig details (`venue`, `address` in `src/gig-plan-model.ts`). The pack already includes the plan, so the address is on the phone at the gig.

**Vibe cook.** Yes.

### 9. A one-page rundown for the glove box

**You get.** From the gig, a plain page: date, call, venue, song order, key, tempo, leader, backup. The phone can print it or save it as a PDF from the browser's own share. It works offline from the pack.

**Who.** Band leader.

**Size.** S. Read-only view over the pack and the songs it already holds.

**Risk.** Legal: it is the same private chart the player already has, on paper. Do not put the page on a public link. Do not add chords beyond title, key, and tempo in the first version; a full lyric printout is a bigger copyright surface for a page someone might photograph and forward.

**Builds on.** Gig pack, `gigLine`.

**Vibe cook.** Yes.

### 10. Half time and double time on the metronome

**You get.** One control that halves or doubles the click. The song's stored tempo stays as it was until the player saves a version. This is the button for the case the song-search plan measured: a lookup that returns exactly double the tempo the player means.

**Who.** Solo player.

**Size.** S. `src/metronome-view.tsx` and `src/metronome.ts`.

**Risk.** Low if the scroll percentage and the stored tempo stay put. The plan's one run on the 15 library songs found 2 of 10 answered tempos were exactly double. That is a reason to add the button, not a rate to quote beyond that run.

**Builds on.** Metronome. The song-search plan's tempo notes (`docs/PLAN-song-search-layers.md`).

**Vibe cook.** Yes.

### 11. A count-in on a song you did not Learn

**You get.** Before auto-scroll or the click starts, one bar of count-in at the song's tempo. Learned songs already get this (`countIn` in `src/cues.tsx`). Ordinary songs start cold.

**Who.** Solo player, band member.

**Size.** S, if it only counts on this phone. The gig leader already has a count-in control for the band; this idea must not add a second one.

**Risk.** Live sync if someone wires it to the gig clock. Keep it off the stage bar. Audio still needs a tap, which the metronome already handles.

**Builds on.** `countIn`, metronome audio, auto-scroll start.

**Vibe cook.** Yes, for the solo sheet only.

### 12. The band note where the player can see it

**You get.** The newest band note as one line under the title while the chart is up, not only inside the closed Song info row. Tap it for the rest. Admins still write it the way they do now (500 characters, band-only, never copied into a share).

**Who.** Band member, band leader.

**Size.** S. `src/song-notes.tsx` and `src/song-info.tsx`. The note API stays.

**Risk.** The gig header is already tight below 390 px (the title becomes "10/12" so the account door fits). The line has to be allowed to wrap or to hide on that bar. A note is band data; a guest sees it only when their pass already includes the chart.

**Builds on.** Band notes, Song info.

**Vibe cook.** Yes.

### 13. Guitar shapes for the guitarist, sounding chords for everyone else

**You get.** A personal setting, "I play the capo shapes." That phone shows the shapes the chart was written with. Every other phone, and the stored song, stay on the sounding key. The bass default stays sounding, which is the rule `src/song-paste.ts` already states.

**Who.** Band member who plays guitar. Solo player who sometimes plays guitar.

**Size.** M. Personal settings, the paste's capo view (`CAPO_VIEW`, `capoNote`), and the sheet draw. The saved ChordPro should stay the sounding chart so the band has one song.

**Risk.** Data, if a guitarist's phone saves the shapes back over the band song. The cook has to make the view local, the way Nashville is local. Do not add a second ChordPro.

**Builds on.** Capo paste, personal defaults, transpose.

**Vibe cook.** After a yes-no: the shapes have to be recoverable from the sounding chart plus the capo number. Today the capo survives as a key note (`Capo 2 for guitar`), which is enough only when that note is still there.

### 14. The key jumps, listed on the set

**You get.** On a setlist and on a gig, a line such as the key of each song in order, so a singer can see a hard jump before the night. Display only. It does not change what anyone plays. Idea 5 is the version that stores a different key.

**Who.** Band leader, band member.

**Size.** S. Setlist rows already know the songs. `src/setlist-builder.tsx` and the gig card.

**Risk.** Low. A song with no key shows a dash. Transpose on one phone must not rewrite the list the other phones see, unless idea 5 has landed.

**Builds on.** Setlist builder, song key fields. Running time is already on the setlist (`src/setlist-builder-model.ts`); this does not replace it.

**Vibe cook.** Yes.

### 15. Loop this section on this phone

**You get.** From a section, Loop. The chart and the click repeat that section until Stop. The band is not moved. Useful in a rehearsal for one player woodshedding a bridge.

**Who.** Solo player, teacher.

**Size.** M. Scroll clock (`src/scroll-timing.ts`), section positions, metronome. The checks around scroll (`check:scroll`, `check:learned`, `check:teach`) are sensitive.

**Risk.** Live sync if the loop runs while this phone is leading a gig. Disable Loop when this phone is the live leader. Data: a loop is not a saved version unless the player saves one.

**Builds on.** Idea 4's section positions, metronome, scroll clock.

**Vibe cook.** No. The scroll clock is the wrong place to improvise.

### 16. Tags on band songs

**You get.** The same kind of tag a band setlist already has, on a band song: "worship", "closer", "needs work". Filter the band song list by a tag. Tags are the band's, not a public category.

**Who.** Band leader.

**Size.** M. `src/band-library-model.ts` (songs have no `tags`; setlists do), the band song list, and the Worker table for band songs. `SQL-TODO.md` says a new column type has to be added as an exact string in the allow-list or every Room refuses to start.

**Risk.** Data. Old phones and old band files must still read a song with no tags. Tags must not be used as a permission. They are labels.

**Builds on.** Setlist tags (`visibleSetlists`, `setlistTags`).

**Vibe cook.** No. It is a stored column on the Room.

### 17. "I'm not ready" on a song in the pack

**You get.** A band member marks a song in the downloaded gig. The leader sees the names on the gig card before Start. It does not block Start. It is not a chat message.

**Who.** Band member, band leader.

**Size.** M. Gig card, one small route or a field on the existing gig, the member's pack screen.

**Risk.** Data. It is a person's status, so it should clear when the gig ends and should not be copied into a guest pass. Offline: the member can mark it on the phone and the leader sees it when the phone next reaches the server. Do not send it on the live follow socket.

**Builds on.** Gig card, lineup, pack receipts (those already record who downloaded).

**Vibe cook.** After a yes-no: store it on the gig, or reuse band notes. Band notes are admin-written and song-scoped, so they are the wrong box. A gig field is cleaner and is not a vibe cook.

### 18. One readiness list before Start

**You get.** On the gig card, one list: pack downloaded or not (already a receipt), app version if the phone has been seen, and whether this phone has done Line up with the band. The live check-in already talks about versions once the gig is going (`src/gig-check-in.tsx`). This is the same facts before the downbeat.

**Who.** Band leader.

**Size.** M. Gig card, pack receipts, the version words, the metronome's per-phone speaker delay (`leadSheetsMetronome` is per phone, not per account, so "lined up" can only be known for phones that have opened the gig on this server).

**Risk.** A phone that has not been online cannot be marked current. The list has to say "not heard" rather than "behind." Do not build a new live protocol to ask. Cost: none.

**Builds on.** Pack receipts, gig check-in version lines, Sync check's Line up with the band.

**Vibe cook.** No. The honest empty state is most of the work.

### 19. Download the song as a ChordPro file

**You get.** From a song the player owns, Save a file other chord apps can open. The text is the ChordPro the app already stores (`songToChordPro` in `src/chordpro.ts`). The player chooses where the file goes. Groovist does not upload it.

**Who.** Solo player, band leader.

**Size.** S. One action on the song menu in `src/controls.tsx` or the editor.

**Risk.** Legal and privacy only in the sense that the player is taking lyrics off the phone on purpose. A private or band copy should follow the share rule: if `canSendOn` is false, the file action is hidden, the same way reshare is hidden. Do not offer this on a guest pass.

**Builds on.** ChordPro codec, share choice (`src/share-rule.ts`, `canSendOn`).

**Vibe cook.** Yes, for the player's own songs. The band-copy rule makes it a slightly wider cook, still S.

### 20. Add the gig to the phone's calendar

**You get.** A file the phone's calendar can open: title, day, call time, start, venue, address. No calendar account is connected to Groovist.

**Who.** Band leader, band member.

**Size.** S. Built from `GigPlan` fields that already exist. A download or a share of a `.ics` text the phone makes.

**Risk.** Low. Do not call Google Calendar or Apple from the server. Times are stored as `HH:MM` with no timezone (`src/gig-plan-model.ts`). The file should use the phone's zone and the cook should say that in the confirmation line, so a band across two zones is not surprised later.

**Builds on.** Gig details, `gigLine`.

**Vibe cook.** Yes.

### 21. A quiet chart while it scrolls

**You get.** While auto-scroll is running, Song info, the metronome editor, and the unread-chat badge step out of the way. The follow strip stays on a gig. One tap brings the controls back. The folded song bar already hides some controls (`src/song-chrome.tsx`); this finishes the job for the eyes, not for the band.

**Who.** Solo player, band member.

**Size.** S. CSS and the chrome fold. `check:gig-corners` and `check:headers` care about what stays on screen.

**Risk.** Hiding the gig strip, the leader's Next, or the account door would be a stage bug. Those stay. The badge hiding is visual; the unread count remains in Settings.

**Builds on.** Song chrome fold, settings door badge.

**Vibe cook.** Yes, if the cook's check is a screenshot-level assertion of what is still on the gig bar.

### 22. A big beat for a phone across the stand

**You get.** A full-screen pulse at the metronome's tempo, for a phone propped where the player can see it and not read a chart. It is this phone's click. It does not lead the band and does not change anyone else's tempo.

**Who.** Solo player. A drummer in the band can use it on their own phone.

**Size.** S. `src/metronome-sheet.tsx` and `src/metronome-audio.ts`.

**Risk.** Live sync if the screen is fed by the gig clock and then drifts. Keep it on the local metronome only. Battery and wake lock already exist; the screen should use them. iOS still will not report battery.

**Builds on.** Metronome, beat dot, wake lock.

**Vibe cook.** Yes.

### 23. Songs in the next gig with no timing on this phone

**You get.** On the gig card, the songs whose pack has no band timing and whose copy on this phone has no taught or learned version. It is a practice list, not a grade of the player. Idea 1 is what puts a timing in the pack. This list is useful before that, and still useful after, for songs the band left untimed.

**Who.** Band member, band leader.

**Size.** S. Pack songs, `timingVersions` in `src/song-version.ts`, the next-gig card.

**Risk.** Low. The list is per phone. It must not claim "the band has not learned this" when only this phone has no version.

**Builds on.** Next gig card, scroll versions, pack `bandTiming`.

**Vibe cook.** Yes.

### 24. A same-title warning when you share into the band

**You get.** When a player shares a song into a band that already has a song with the same title and artist, the phone says so and asks: share as a second song, or open the one the band has. Both can be saved. The server still treats them as different songs unless they share a lineage id.

**Who.** Band leader, band member.

**Size.** M. The share step in `src/band-library.tsx` and the band song list. The Worker should not grow a "same song" check.

**Risk.** Data and the privacy rule. `CLAUDE.md` forbids deciding "same song" by title or by print. A warning the player reads is allowed. A server refusal based on the title is not. The copy must say these are two charts that happen to have the same name.

**Builds on.** Band library share, `worker/share-guard.ts` (leave it on ids).

**Vibe cook.** After a yes-no: the warning text has to be read by the owner so it cannot be mistaken for a block.

### 25. Find a song by a line of the lyric, on the phone

**You get.** The library search also matches the words on the chart. "Hold the line" finds the song. The search runs on the phone. Nothing is sent. Today `matchingSongs` in `src/search.ts` matches title and artist only. Key, band, and "has a timing" chips already exist.

**Who.** Solo player, band leader, band member.

**Size.** S. `src/search.ts` and the search box. Band library search uses the same helper.

**Risk.** Privacy. Paste lookup already sends up to two sung lines to MusicBrainz when a paste has no title, and the privacy page says so. This search must not. A guest who is not allowed to see a song must not find it by lyric either; the list they search is already the list they can open.

**Builds on.** `matchingSongs`, library search, band library search.

**Vibe cook.** Yes.

### 26. A file from the other chord app the band actually uses

**You get.** Import files accepts the one format the owner names (MusicXML is the one already reserved, and `READERS.musicxml` is `null`). The file becomes a review row, then a normal song. The plan's fifth import cook exists and is waiting on that name.

**Who.** Solo player, band leader.

**Size.** M, once the format is named. MusicXML is XML and can be read without a new library. A closed format from one commercial app may not.

**Risk.** Data: a bad parser invents a chart. The row should say Check this whenever a part did not transfer. Legal: the player supplies the file. Do not add a downloader for that app's cloud.

**Builds on.** Import files. Plan: `docs/PLAN-bulk-import.md` cook `bulk-import-app-files`.

**Vibe cook.** After a yes-no: which app. Until then there is nothing to cook.

### 27. Grab a chart from search, after the legal list is closed

**You get.** On a search result, Grab. The Worker fetches one chart page, throws the page away, and the phone shows the sheet in the editor. The player taps Save. The phone never calls the chord site. This is `docs/PLAN-chord-grab.md`, and its cooks are not queued.

**Who.** Solo player, band leader.

**Size.** L. A new Worker fetch path, the search list, the editor, the privacy page, and a credit line on the song.

**Risk.** Legal. The plan's own section 5 is the risk write-up: the owner lifted "never fetch chord pages" for this feature and kept "never store the fetched page." `LEGAL-TODO.md` row 2 says the DMCA agent is not filed, and that the safe-harbor step matters before a public sharing feature. Grab is the Worker copying a chart onto a player's phone. Cost: the fetches have to sit under the spend guard's spirit even if they are not relay bytes; the plan caps them. Do not start this while row 2 is open.

**Builds on.** Song search, `readPaste`, the editor. Plan cooks `chord-grab-worker` and `chord-grab-app`.

**Vibe cook.** No.

### 28. A practice link for one song, for someone who is not a friend

**You get.** A teacher or a leader sends one song to a person who will make an account and open that song, and will not see the rest of the band. Today the paths are: friend plus send-song, or a guest pass for a whole gig. `my-setlist` codes are refused on purpose (`CLAUDE.md`).

**Who.** Teacher, band leader.

**Size.** L. A new code kind in `worker/codes.ts` and `src/code-link.ts`, a claim screen, and a copy that obeys lineage.

**Risk.** Legal and data. This is another way lyrics leave the locker. It needs the same claim-once, expiry, and "private means cannot pass on" rules as guest passes and shares. A link that works without an account would put the chart on anyone who is forwarded the URL. The guest-pass screen already warns that a screenshot cannot be recalled. This link needs the same sentence.

**Builds on.** Codes, guest pass claim, send-song, share guard.

**Vibe cook.** No.

### 29. A medley mark that does not move the band by itself

**You get.** Between two songs in a set, the leader can mark "goes straight on." The setlist shows it. On stage, Next still requires the half-second hold. The mark tells the leader and the band that applause is not the plan. It does not fire Next when the scroll hits the bottom.

**Who.** Band leader, band member.

**Size.** S for the label on the setlist and the gig order. L if it auto-advances the band.

**Risk.** Live sync is the entire risk of the automatic version. The label-only version has none. `docs/gig-drills.md` drill 1 is about a double Next. An automatic advance would need those drills run first. Do the label.

**Builds on.** Setlist order, gig song order, the hold-to-move rule in `src/stage-bar.tsx`.

**Vibe cook.** Yes, for the label. No, for auto-advance.

### 30. Change the set between songs, once phones can follow a live edit

**You get.** Between songs, the leader adds, drops, or reorders, and every phone's pack updates before the next song. `src/gig-songs.tsx` already says the set is locked once the gig starts. `worker/room-gig.ts` says the order is locked until phones can follow a change on stage.

**Who.** Band leader.

**Size.** L. The gig song editor, the pack rev, and every phone applying a new order without skipping or doubling.

**Risk.** Live sync. This is the class of bug the field drills are for (double Next, late change, leader's phone off). `docs/sync-results.md` has no measured row. Build this after a drill pass, not before.

**Builds on.** Gig song lock, pack rev, live order in the stage bar.

**Vibe cook.** No.

### 31. Come back to the line you were on

**You get.** Leave a song and open it later, and the chart is where you left it, on this phone, for this account. A gig still opens at the top, because the band position is the leader's, not your bookmark.

**Who.** Solo player, teacher.

**Size.** S. A per-account, per-song scroll position next to the other phone-only keys in `src/data-kinds.ts` and `src/storage.ts`. It is not backed up, same as text size per song.

**Risk.** Low. Account switch on a shared phone must not show the other person's place (`leadSheetsLeftBy` is the existing pattern). Do not restore a position during a live gig.

**Builds on.** Per-account phone storage, `#sheet-scroll`.

**Vibe cook.** Yes.

### 32. Rehearsal ticks on this phone

**You get.** On a setlist, check off a song you have run today. The ticks are on this phone, for this account, and they clear when you say so. They are not a band poll and they do not change the set.

**Who.** Solo player, band member, teacher.

**Size.** S. Setlist list in `src/library-lists.tsx` or the setlist builder, plus one phone key.

**Risk.** Low, if they never sync. A band-wide "we ran this" is idea 17's shape and is a different cook.

**Builds on.** Setlist rows, per-account local storage.

**Vibe cook.** Yes.

## Do not build

These are directions, not a backlog. Each one fights a rule the repo already wrote down, or spends money and legal attention on a problem a cheaper idea already covers.

### 1. A shared library of charts anyone can browse

The handoff says a pooled library of copyrighted lead sheets is the thing the app must not become. Sharing is private, by id and lineage, to a friend, a band, or a guest pass. A "discover songs other people added" tab breaks that on purpose. It also arrives before a DMCA agent is on file (`LEGAL-TODO.md` row 2).

### 2. A paid relay so the click feels finished

Terry's note in the drills and in `docs/sync-results.md` is that no paid route is used. The spend guard caps relay use. The three routes are Wi-Fi, free STUN, and the server. The 24 drills have not been run, and the results table is empty. Paying for TURN before a single filmed run would spend money on a sync problem the band has not measured. Run the drills. Then decide.

### 3. Type a title and let a model write the chart

The November 2026 handoff's add-a-song flow researched a song and wrote lyrics, chords, and a bass lesson, and it failed in production when the work ran inside the tap. The honesty rule was: if the recording cannot be identified, invent nothing. The app since then adds songs by search, paste, import, and by listening to a file the player already has. A generator that writes lyrics is a copyright and a cost problem, and it throws away the "do not invent a section" rule. Learn this song and paste are the paths that stay inside what the player brought.

### 4. Photos and scans as the next cook

`docs/cooks/bulk-import-photos.md` says the cook is not queued. It needs a probe, a vision model, an API key, a per-day and per-month cap, a privacy sentence, and a notice before anything leaves the phone. `READERS.image` is `null`. The same player win for files that already have text is idea 3, which stays on the phone and costs nothing. Do the PDF reader first. Revisit photos only with the probe's numbers and a key the owner is willing to pay for.

### 5. Lyrics on a projector or a second screen for the room

Nothing in the app sends a chart to a display the congregation or the crowd can read. That is a public performance of the lyric, a different product from a player's phone, and a different license from the private locker. Guest pass, band share, and send-song are all account-to-account. A "present to the room" mode would be the public library in hardware form.

## What this pass did not do

The app was not run in a browser. Ranks come from reading the code and the docs, not from a rehearsal. `docs/gig-drills.md` and `docs/sync-results.md` are blank, so nothing here claims the live follow meets the pass bar in those files. Plans in `docs/PLAN-*.md` describe cooks that are partly landed: import of text and Word is in the app, ChordPro storage is in the app, and chord grab, PDF, photos, and other-app files are not. Where a plan and the code disagree, the code is what this list treats as shipped.
