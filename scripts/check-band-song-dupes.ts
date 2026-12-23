import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import type { BandLibrary, BandSetlist } from "../src/band-library-model.ts";
import type { SongContent } from "../src/chordpro.ts";
import { chartAlreadyShared } from "../src/chart-key.ts";
import { startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { downloadBandFile, importBandFile } from "./band-move.ts";
import { openSite } from "./chrome.ts";
import { todayPlus } from "./gig-dates.ts";
import { appShareBody, chartText, reproBandDupes } from "./repro-band-dupes.ts";
import { openBandSection } from "./nav-band.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const pass = (message: string) => console.log(`ok   ${message}`);
type Player = Awaited<ReturnType<typeof passwordPlayer>>;

const library = async (who: Player, bandId: string) => {
  const reply = await who.call("/api/bands/library", { bandId });
  assert.equal(reply.status, 200, `${who.name} reads the band library (${JSON.stringify(reply.body)})`);
  return reply.body as BandLibrary;
};

const older = (a: { sharedAt: number; songId: string }, b: { sharedAt: number; songId: string }) => a.sharedAt - b.sharedAt || (a.songId < b.songId ? -1 : a.songId > b.songId ? 1 : 0);

async function perSharer(base: string, origin: string, shared: Awaited<ReturnType<typeof reproBandDupes>>) {
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikedupes");
  const code = (await shared.terry.call("/api/codes", { kind: "band", bandId: shared.bandId })).body.code as string;
  assert.equal((await mike.call("/api/bands/join", { code })).status, 200, "Mike joins Neon Notes");
  const mikes = await mike.call("/api/bands/library/share-song", appShareBody(shared.bandId, shared.song, "public", 11));
  assert.equal(mikes.status, 200, `Mike shares the same chart (${JSON.stringify(mikes.body)})`);
  assert.equal(mikes.body.alreadyInBand, undefined, "Mike's own first share is a new row");
  assert.notEqual(mikes.body.songId, shared.songId, "Mike's row is not Terry's row");
  const songs = (await library(shared.terry, shared.bandId)).songs.filter((item) => item.song.title === "Neon Moon");
  assert.equal(songs.length, 2, "the same chart shared by two members is two rows");
  const terrys = songs.find((item) => item.sharedBy === shared.terry.userId);
  assert.deepEqual([terrys?.songId, terrys?.sharedAs], [shared.songId, "private"], "Terry's Private row is untouched");
  pass("a second member sharing the same chart still gets their own row");
}

async function collapseExisting(terry: Player) {
  const bandId = (await terry.call("/api/bands/create", { name: "Collapse" })).body.bandId as string;
  const alphaSong = chartText("Chart Alpha", "Terry Bass", "Alpha line, the one that stays");
  const betaSong = chartText("Chart Beta", "Terry Bass", "Beta line, edited until it matches");
  const gammaSong = chartText("Chart Gamma", "Terry Bass", "Gamma line, a different chart");
  const twinA = chartText("Twin Title", "Terry Bass", "Twin chart, first line");
  const twinB = chartText("Twin Title", "Terry Bass", "Twin chart, second line");
  const share = async (chordpro: string, title: string) => {
    const reply = await terry.call("/api/bands/library/share-song", appShareBody(bandId, chordpro, "public", title.length));
    assert.equal(reply.status, 200, `Terry shares ${title} (${JSON.stringify(reply.body)})`);
    return reply.body as { songId: string; sharedAt: number; rev: number };
  };
  const alpha = await share(alphaSong, "Chart Alpha");
  const beta = await share(betaSong, "Chart Beta");
  const gamma = await share(gammaSong, "Chart Gamma");
  await share(twinA, "Twin Title");
  await share(twinB, "Twin Title");
  const before = await library(terry, bandId);
  assert.equal(before.songs.length, 5, "five shares of different charts are five rows");
  assert.equal(before.songs.filter((item) => item.song.title === "Twin Title").length, 2, "the same title with different charts stays two rows");
  const setlist = await terry.call("/api/bands/library/share-setlist", {
    bandId,
    name: "Both copies",
    songIds: [beta.songId, gamma.songId, alpha.songId],
    tags: [],
    choice: "private",
    localId: null,
  });
  assert.deepEqual((setlist.body as BandSetlist).songIds, [beta.songId, gamma.songId, alpha.songId], "the setlist is stored with both chart ids");
  const edited = await terry.call("/api/bands/library/edit-song", { bandId, songId: beta.songId, base: beta.rev, song: { chordpro: alphaSong } });
  assert.equal(edited.status, 200, `editing Beta onto Alpha's chart is saved (${JSON.stringify(edited.body)})`);
  const survivor = [alpha, beta].sort(older)[0].songId;
  const hidden = survivor === alpha.songId ? beta.songId : alpha.songId;
  const after = await library(terry, bandId);
  assert.equal(after.songs.length, 4, "the library view collapses the two identical charts to one row");
  assert.equal(after.songs.filter((item) => item.songId === survivor).length, 1, "the oldest row is the one that shows");
  assert.equal(after.songs.some((item) => item.songId === hidden), false, "the other row stays stored but is not listed");
  assert.equal(after.songs.filter((item) => item.song.title === "Twin Title").length, 2, "different charts with one title are still separate");
  const shown = after.setlists[0];
  assert.deepEqual(shown.songIds, [survivor, gamma.songId], "the setlist names the survivor once, then the other song, in order");
  assert.equal(
    shown.songIds.filter((id) => id === survivor || id === hidden).length,
    1,
    "the collapsed chart shows once",
  );
  assert.ok(
    shown.songIds.every((id) => after.songs.some((item) => item.songId === id)),
    "every setlist id is a song still listed",
  );
  pass("an edit that makes two rows the same chart collapses them in the library and in the setlist");
}

async function retrySameShareId(terry: Player, bandId: string) {
  const song = chartText("Open Road", "Terry Bass", "Miles to go before the show");
  const body = { ...appShareBody(bandId, song, "public", 3), shareId: "share_retry_dupes" };
  const [first, second] = [await terry.call("/api/bands/library/share-song", body), await terry.call("/api/bands/library/share-song", body)];
  assert.deepEqual([first.status, second.status], [200, 200], "the same share id is accepted twice");
  assert.equal(first.body.songId, second.body.songId, "and makes one row");
  assert.equal(second.body.alreadyInBand, undefined, "the share-id retry returns the row it already made");
  const rows = (await library(terry, bandId)).songs.filter((item) => item.song.title === "Open Road");
  assert.equal(rows.length, 1, "the list has that one row");
  pass("the same share id twice yields one row");
}

const SIZES = [
  { name: "phone", width: 360, height: 780, mobile: true },
  { name: "tablet", width: 820, height: 1180, mobile: true },
  { name: "computer", width: 1280, height: 800, mobile: false },
] as const;

async function uiChecks(site: Awaited<ReturnType<typeof openSite>>, origin: string) {
  const app = await appPage(site);
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__consoleErrors = []; const write = console.error.bind(console); console.error = (...args) => { window.__consoleErrors.push(args.map((item) => String(item && item.message ? item.message : item)).join(" ")); write(...args); };`,
  });
  const view = (name: string) => app.until(`document.querySelector(".bands-sheet, .band-page")?.dataset.view === ${JSON.stringify(name)} && !document.querySelector(".bands-sheet, .band-page").textContent.includes("Loading")`, `the ${name} view`, 15000);
  const noticed = (pattern: string) => app.until(`new RegExp(${JSON.stringify(pattern)}).test(document.querySelector(".bands-notice")?.textContent ?? "")`, `the notice ${pattern}`);
  const sizeOf = (size: (typeof SIZES)[number]) => site.send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  await app.openBands();
  await view("list");
  await app.type("New band", "Night Band");
  await app.click("Create band");
  await view("band");
  await openBandSection(site, null, "Songs");

  const title = "Fire Away";
  const shareOnce = async (expectAlready: boolean) => {
    await app.click("+ Add songs");
    await app.type("Find a song", title);
    const row = await site.evaluate<{ text: string; disabled: boolean; clicked: boolean }>(
      `(() => { const button = [...document.querySelectorAll(".band-library-pick-row")].find((item) => item.firstChild?.textContent === ${JSON.stringify(title)}); const found = { text: button?.textContent ?? "", disabled: !!button?.disabled, clicked: false }; if (button && !button.disabled) { button.click(); found.clicked = true; } return found; })()`,
    );
    if (expectAlready) {
      assert.match(row.text, /Already in the band/, "the picker says the song is already in the band");
      assert.equal(row.disabled, false, "the hint does not disable the row");
    }
    assert.equal(row.clicked, true, `${title} to pick`);
    await settle();
    await app.click("Private");
    await app.click("Share");
    await noticed(expectAlready ? `${title} is already in Night Band as Private` : `Shared ${title} as Private`);
    await app.until(`document.querySelectorAll(".band-library-songs li").length === 1`, "the one band song");
  };

  for (const size of SIZES) {
    await sizeOf(size);
    await settle();
    await shareOnce(size.name !== "phone");
    await shareOnce(true);
    const fit = await site.evaluate<{ songs: number; notice: string; scroll: number; width: number; left: number; right: number; errors: string[]; consoleErrors: string[] }>(
      `(() => { const sheet = document.querySelector(".band-page")?.getBoundingClientRect() ?? { left: 0, right: 0 }; return { songs: document.querySelectorAll(".band-library-songs li").length, notice: document.querySelector(".bands-notice")?.textContent ?? "", scroll: document.documentElement.scrollWidth, width: window.innerWidth, left: sheet.left, right: sheet.right, errors: window.__errors ?? [], consoleErrors: window.__consoleErrors ?? [] }; })()`,
    );
    assert.equal(fit.songs, 1, `${size.name} Songs list has one row`);
    assert.match(fit.notice, /is already in Night Band as Private/, `${size.name} notice says the song is already in the band`);
    assert.ok(fit.scroll <= fit.width && fit.left >= -1 && fit.right <= fit.width + 1, `${size.name} has no horizontal overflow (${JSON.stringify(fit)})`);
    assert.deepEqual(fit.errors, [], `${size.name} has no page errors (${fit.errors.join("; ")})`);
    assert.deepEqual(fit.consoleErrors, [], `${size.name} has no console errors (${fit.consoleErrors.join("; ")})`);
    pass(`${size.name} ${size.width}x${size.height}: one song, already-in-band notice, no overflow, no console errors`);
  }

  const bandId = await site.evaluate<string>(`location.hash.match(/#\\/band\\/([^/?]+)/)?.[1] ?? ""`);
  assert.ok(bandId, "the band page names its band");
  const copied = await site.evaluate<boolean>(`(() => {
    const key = "leadSheetsLibraryV2";
    const raw = JSON.parse(localStorage.getItem(key) ?? "null");
    const fire = raw?.songs?.find((song) => song.title === "Fire Away" || (typeof song.chordpro === "string" && song.chordpro.includes("{title: Fire Away}")));
    if (!fire) return false;
    const id = (raw.lastSongId ?? 0) + 1;
    raw.songs.push(fire.chordpro ? { id, chordpro: fire.chordpro.replace("{title: Fire Away}", "{title: Public Copy}") } : { ...fire, id, title: "Public Copy" });
    raw.lastSongId = id;
    localStorage.setItem(key, JSON.stringify(raw));
    return true;
  })()`);
  assert.equal(copied, true, "a second local song with Fire Away's chart is on this phone");
  await site.send("Page.navigate", { url: `${origin}/#/band/${bandId}?s=songs` });
  await view("band");
  await app.click("+ Add songs");
  await app.type("Find a song", "Public Copy");
  const copyRow = await site.evaluate<{ text: string; disabled: boolean }>(
    `(() => { const button = [...document.querySelectorAll(".band-library-pick-row")].find((item) => item.firstChild?.textContent === "Public Copy"); return { text: button?.textContent ?? "", disabled: !!button?.disabled }; })()`,
  );
  assert.doesNotMatch(copyRow.text, /Already in the band/, "a different title is not marked already in the band");
  assert.equal(copyRow.disabled, false, "the row stays enabled");
  pass("the picker leaves a different title unmarked");

  const made = await site.evaluate<{ survivor: string; hidden: string }>(`(async () => {
    const bandId = ${JSON.stringify(bandId)};
    const post = async (path, body) => {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json", "X-Song-Shape": "chordpro" }, body: JSON.stringify(body) });
      const reply = await response.json();
      if (response.status !== 200) throw new Error(path + " " + response.status + " " + JSON.stringify(reply));
      return reply;
    };
    const lib = await post("/api/bands/library", { bandId });
    const fire = lib.songs.find((item) => (item.song.chordpro ?? "").includes("{title: Fire Away}"));
    const shared = await post("/api/bands/library/share-song", { bandId, song: { chordpro: "{title: Other Chart}\\n{artist: Sam Rivera}\\n[D]a different line" }, choice: "public", localId: null, shareId: "share_hidden_card" });
    await post("/api/bands/library/edit-song", { bandId, songId: shared.songId, base: shared.rev, song: { chordpro: fire.song.chordpro } });
    const after = await post("/api/bands/library", { bandId });
    const hidden = after.aliases?.[shared.songId] ? shared.songId : fire.songId;
    const survivor = after.aliases[hidden];
    await post("/api/bands/notes/add", { bandId, songId: hidden, body: "Note on the hidden row", noteId: "note_hidden_card" });
    return { survivor, hidden };
  })()`);
  await site.send("Page.navigate", { url: `${origin}/#/band/${bandId}?s=chat` });
  await view("band");
  const survivorJs = JSON.stringify(made.survivor);
  await app.until(
    `(() => { const card = document.querySelector(".chat-band-song"); return !!card && card.tagName === "A" && !card.textContent.includes("No longer in this band") && (card.getAttribute("href") ?? "").includes(${survivorJs}); })()`,
    "the collapsed card opens the survivor",
  );
  const aliasOf = await site.evaluate<string | null>(`new Promise((done) => {
    const open = indexedDB.open("mls-phone");
    open.onerror = () => done(null);
    open.onsuccess = () => {
      const req = open.result.transaction("bandSongs").objectStore("bandSongs").get(${JSON.stringify(`${bandId}/${made.hidden}`)});
      req.onsuccess = () => done(req.result ? req.result.aliasOf ?? "" : null);
    };
  })`);
  assert.equal(aliasOf, made.survivor, "the phone keeps the collapsed id as the survivor");
  await site.evaluate(`document.querySelector(".chat-band-song").click()`);
  await app.until(`document.body.textContent.includes("Note on the hidden row")`, "the survivor shows the hidden row's note");
  pass("a chat card for a collapsed id opens the survivor and shows that row's note");
}

/** A one-line chart. Title is not part of the print, so a second title with this body is the same chart. */
const localChart = (title: string, lyric: string): SongContent => ({
  title,
  artist: "Sam Rivera",
  keyLabel: "C major",
  keyRoot: "C",
  keyMode: "major",
  keyNote: "",
  tempo: null,
  tempoNote: "",
  timeSignature: "",
  officialRuntimeSec: null,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [{ heading: "Verse 1", lines: [{ chords: "G", lyrics: lyric }] }],
});

function sameChartHint() {
  const shared = localChart("Private chart", "the line the band already has");
  const copy = localChart("Private chart", "the line the band already has");
  const renamed = localChart("Other title", "the line the band already has");
  const other = localChart("Private chart", "a different line");
  const blank = { ...localChart("Private chart", "the line the band already has"), body: [] };
  const mine = [{ sharedBy: "sam", song: shared }];
  assert.equal(chartAlreadyShared(copy, mine, "sam"), true, "the same title and the same chart match");
  assert.equal(chartAlreadyShared(renamed, mine, "sam"), false, "a different title is not already in the band");
  assert.equal(chartAlreadyShared(other, mine, "sam"), false, "a different chart does not match");
  assert.equal(chartAlreadyShared(blank, mine, "sam"), false, "a blank chart is not already in the band");
  assert.equal(chartAlreadyShared(blank, [{ sharedBy: "sam", song: blank }], "sam"), false, "two blank charts are not the same song");
  assert.equal(chartAlreadyShared(copy, mine, "lee"), false, "another member's row does not mark this member's song");
  pass("a local song is marked already in the band only when its title and non-empty chart match");
}

/** Two stored rows with one chart. The library view collapses them; the file still has both. */
async function collapsedPair(terry: Player) {
  const bandId = (await terry.call("/api/bands/create", { name: "Same Chart" })).body.bandId as string;
  const alphaSong = chartText("Same Chart", "Terry Bass", "One chart, shared twice in the file");
  const betaSong = chartText("Other Chart", "Terry Bass", "Other chart, edited onto the first");
  const share = async (chordpro: string) => {
    const reply = await terry.call("/api/bands/library/share-song", appShareBody(bandId, chordpro, "public", 4));
    assert.equal(reply.status, 200, `share (${JSON.stringify(reply.body)})`);
    return reply.body as { songId: string; sharedAt: number; rev: number };
  };
  const alpha = await share(alphaSong);
  const beta = await share(betaSong);
  const edited = await terry.call("/api/bands/library/edit-song", { bandId, songId: beta.songId, base: beta.rev, song: { chordpro: alphaSong } });
  assert.equal(edited.status, 200, "the second row is edited onto the first chart");
  const survivor = [alpha, beta].sort(older)[0].songId;
  const hidden = survivor === alpha.songId ? beta.songId : alpha.songId;
  return { terry, bandId, survivor, hidden, alphaSong };
}

async function importKeepsBothRows(terry: Player) {
  const { bandId } = await collapsedPair(terry);
  const admin = { base: terry.base, origin: TEST_ORIGIN, cookie: terry.cookie };
  const file = await downloadBandFile(admin, bandId);
  assert.equal(file.status, 200, "the band file downloads");
  assert.equal(file.body.songs.length, 2, "the file still holds both rows");
  const dest = (await terry.call("/api/bands/create", { name: "Imported Charts" })).body.bandId as string;
  const first = await importBandFile(admin, dest, JSON.stringify(file.body));
  assert.deepEqual(first.body.songs, { added: 2, skipped: 0 }, "the first import adds both rows");
  const stored = await downloadBandFile(admin, dest);
  assert.equal(stored.body.songs.length, 2, "both rows are stored, not dropped by the print match");
  assert.equal((await library(terry, dest)).songs.length, 1, "the library view still shows the one chart");
  const second = await importBandFile(admin, dest, JSON.stringify(file.body));
  assert.deepEqual(second.body.songs, { added: 0, skipped: 2 }, "the second import skips both rows by sent id");
  assert.equal((await downloadBandFile(admin, dest)).body.songs.length, 2, "the second import did not add a row");
  pass("import keeps a second same-chart row, and a second import skips it");
}

type GigView = { packRev: number; songIds: string[]; songCount: number };

async function gigPlaysSurvivor(terry: Player) {
  const bandId = (await terry.call("/api/bands/create", { name: "Gig Charts" })).body.bandId as string;
  const alphaSong = chartText("Gig Alpha", "Terry Bass", "Alpha stays");
  const betaSong = chartText("Gig Beta", "Terry Bass", "Beta is edited onto alpha");
  const gammaSong = chartText("Gig Gamma", "Terry Bass", "Gamma stays its own chart");
  const share = async (chordpro: string) => {
    const reply = await terry.call("/api/bands/library/share-song", appShareBody(bandId, chordpro, "public", 5));
    assert.equal(reply.status, 200, `share (${JSON.stringify(reply.body)})`);
    return reply.body as { songId: string; sharedAt: number; rev: number };
  };
  const alpha = await share(alphaSong);
  const beta = await share(betaSong);
  const gamma = await share(gammaSong);
  const setlist = await terry.call("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds: [beta.songId, gamma.songId, alpha.songId], tags: [], choice: "public", localId: null });
  const setlistId = (setlist.body as BandSetlist).setlistId;
  const plan = (name: string) => terry.call("/api/bands/gig/plan", { bandId, setlistId, name, date: todayPlus(14) });
  const open = (gigId: string) => terry.call("/api/bands/gig/open", { bandId, gigId });
  const early = await plan("Early gig");
  assert.equal(early.status, 200, `the gig is planned before the charts match (${JSON.stringify(early.body)})`);
  const earlyId = (early.body.gig as { gigId: string }).gigId;
  assert.deepEqual((early.body as GigView).songIds, [beta.songId, gamma.songId, alpha.songId], "the early gig starts with both chart ids");
  const edited = await terry.call("/api/bands/library/edit-song", { bandId, songId: beta.songId, base: beta.rev, song: { chordpro: alphaSong } });
  assert.equal(edited.status, 200, "beta's chart becomes alpha's");
  const survivor = [alpha, beta].sort(older)[0].songId;
  const hidden = survivor === alpha.songId ? beta.songId : alpha.songId;
  const shown = [survivor, gamma.songId];
  const opened = await open(earlyId);
  const earlyView = opened.body as GigView;
  assert.deepEqual([earlyView.songIds, earlyView.songCount, earlyView.packRev], [shown, 2, 2], "opening the early gig shows the survivor once at a new pack rev");
  const pack = await terry.call("/api/bands/gig/pack", { bandId, gigId: earlyId });
  const packed = (pack.body.songs as { songId: string }[]).map((item) => item.songId);
  assert.deepEqual(packed, shown, "the pack plays the survivor once, not the hidden id");
  assert.equal((await open(earlyId)).body.packRev, 2, "reading the pack keeps the derived rev");
  const later = await plan("Later gig");
  const laterView = later.body as GigView;
  const laterId = (later.body.gig as { gigId: string }).gigId;
  assert.deepEqual([laterView.songIds, laterView.songCount], [shown, 2], "a gig planned after the charts match starts on the survivor");
  const saved = await terry.call("/api/bands/gig/songs", { bandId, gigId: laterId, songIds: laterView.songIds });
  assert.equal((saved.body as GigView).packRev, 1, "the planned order was already the collapsed one, so saving it changes nothing");
  assert.equal(shown.includes(hidden), false, "the hidden id is not played");
  pass("planning a gig, opening one, and packing one play the survivor once");
}

/** The band page skips a pack it already holds at this rev (src/bands.tsx). */
const phoneSkipsPack = (heldRev: number, viewRev: number) => heldRev >= viewRev;

async function phonePicksUpCollapsedPack(terry: Player) {
  const bandId = (await terry.call("/api/bands/create", { name: "Pack Charts" })).body.bandId as string;
  const alphaSong = chartText("Pack Alpha", "Terry Bass", "Alpha stays on the pack");
  const betaSong = chartText("Pack Beta", "Terry Bass", "Beta is edited onto alpha");
  const share = async (chordpro: string) => {
    const reply = await terry.call("/api/bands/library/share-song", appShareBody(bandId, chordpro, "public", 6));
    assert.equal(reply.status, 200, `share (${JSON.stringify(reply.body)})`);
    return reply.body as { songId: string; sharedAt: number; rev: number };
  };
  const alpha = await share(alphaSong);
  const beta = await share(betaSong);
  const setlist = await terry.call("/api/bands/library/share-setlist", { bandId, name: "Pack set", songIds: [beta.songId, alpha.songId], tags: [], choice: "public", localId: null });
  const setlistId = (setlist.body as BandSetlist).setlistId;
  const planned = await terry.call("/api/bands/gig/plan", { bandId, setlistId, name: "Saturday", date: todayPlus(14) });
  assert.equal(planned.status, 200, `the gig is planned (${JSON.stringify(planned.body)})`);
  const gigId = (planned.body.gig as { gigId: string }).gigId;
  const held = await terry.call("/api/bands/gig/pack", { bandId, gigId });
  const heldIds = (held.body.songs as { songId: string }[]).map((item) => item.songId);
  assert.deepEqual(heldIds, [beta.songId, alpha.songId], "the phone's pack has both ids");
  assert.equal(held.body.packRev, 1, "that pack is rev 1");
  const edited = await terry.call("/api/bands/library/edit-song", { bandId, songId: beta.songId, base: beta.rev, song: { chordpro: alphaSong } });
  assert.equal(edited.status, 200, "beta's chart becomes alpha's");
  const survivor = [alpha, beta].sort(older)[0].songId;
  const view = (await terry.call("/api/bands/gig/open", { bandId, gigId })).body as GigView;
  assert.deepEqual(view.songIds, [survivor], "the gig now shows the survivor only");
  assert.equal(phoneSkipsPack(held.body.packRev as number, view.packRev), false, "the band page does not keep the pack at the old rev");
  const fresh = await terry.call("/api/bands/gig/pack", { bandId, gigId });
  assert.deepEqual((fresh.body.songs as { songId: string }[]).map((item) => item.songId), [survivor], "the new pack plays the survivor only");
  assert.equal(fresh.body.packRev, view.packRev, "the new pack carries the rev the page asked for");
  assert.equal(phoneSkipsPack(fresh.body.packRev as number, view.packRev), true, "once that pack is held, the page stops fetching");
  assert.equal((await terry.call("/api/bands/gig/open", { bandId, gigId })).body.packRev, view.packRev, "opening again keeps the same derived rev");
  pass("a phone holding the old pack picks up the survivor-only pack");
}

/**
 * The rev a phone stores for the collapsed pack must keep rising: a setSongs that drops the collapse,
 * the collapse ending, and a lineup change each advertise a higher rev, so the band page fetches.
 */
async function packRevMonotonic(terry: Player) {
  const mike = await passwordPlayer(terry.base, TEST_ORIGIN, "Mike Keys", "mikemonotonic");
  const bandId = (await terry.call("/api/bands/create", { name: "Rev Charts" })).body.bandId as string;
  const code = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
  assert.equal((await mike.call("/api/bands/join", { code })).status, 200, "Mike joins Rev Charts");
  const alphaSong = chartText("Rev Alpha", "Terry Bass", "Alpha stays on the rev");
  const betaSong = chartText("Rev Beta", "Terry Bass", "Beta is edited onto alpha");
  const gammaSong = chartText("Rev Gamma", "Terry Bass", "Gamma stays its own chart");
  const share = async (chordpro: string) => {
    const reply = await terry.call("/api/bands/library/share-song", appShareBody(bandId, chordpro, "public", 7));
    assert.equal(reply.status, 200, `share (${JSON.stringify(reply.body)})`);
    return reply.body as { songId: string; sharedAt: number; rev: number };
  };
  const alpha = await share(alphaSong);
  const beta = await share(betaSong);
  const gamma = await share(gammaSong);
  const setlist = await terry.call("/api/bands/library/share-setlist", {
    bandId,
    name: "Rev set",
    songIds: [beta.songId, gamma.songId, alpha.songId],
    tags: [],
    choice: "public",
    localId: null,
  });
  const setlistId = (setlist.body as BandSetlist).setlistId;
  const plan = async (name: string) => {
    const reply = await terry.call("/api/bands/gig/plan", { bandId, setlistId, name, date: todayPlus(15) });
    assert.equal(reply.status, 200, `${name} is planned (${JSON.stringify(reply.body)})`);
    return (reply.body.gig as { gigId: string }).gigId;
  };
  const saturday = await plan("Saturday");
  const sunday = await plan("Sunday");
  const shown = async (gigId: string) => {
    const reply = await terry.call("/api/bands/gig/open", { bandId, gigId });
    assert.equal(reply.status, 200, `the gig opens (${JSON.stringify(reply.body)})`);
    return reply.body as GigView;
  };
  const downloaded = async (gigId: string) => {
    const reply = await terry.call("/api/bands/gig/pack", { bandId, gigId });
    assert.equal(reply.status, 200, `the pack downloads (${JSON.stringify(reply.body).slice(0, 160)})`);
    return { packRev: reply.body.packRev as number, songIds: (reply.body.songs as { songId: string }[]).map((item) => item.songId) };
  };
  const phoneTakes = async (gigId: string, heldRev: number, what: string) => {
    const view = await shown(gigId);
    assert.ok(view.packRev > heldRev, `${what} raises the pack rev (${heldRev} -> ${view.packRev})`);
    assert.equal(phoneSkipsPack(heldRev, view.packRev), false, `${what}: the phone fetches`);
    const held = await downloaded(gigId);
    assert.equal(held.packRev, view.packRev, `${what}: the pack carries the rev the page asked for`);
    assert.deepEqual(held.songIds, view.songIds, `${what}: the pack plays the advertised ids`);
    assert.equal((await shown(gigId)).packRev, view.packRev, `${what}: reading again keeps the rev`);
    assert.equal(phoneSkipsPack(held.packRev, view.packRev), true, `${what}: once that pack is held, the page stops fetching`);
    return held;
  };
  const saturdayBefore = await downloaded(saturday);
  const sundayBefore = await downloaded(sunday);
  assert.deepEqual(saturdayBefore.songIds, [beta.songId, gamma.songId, alpha.songId], "Saturday's pack has both chart ids");
  assert.equal(saturdayBefore.packRev, 1, "that pack is rev 1");
  assert.equal(sundayBefore.packRev, 1, "Sunday's pack is rev 1");
  const edited = await terry.call("/api/bands/library/edit-song", { bandId, songId: beta.songId, base: beta.rev, song: { chordpro: alphaSong } });
  assert.equal(edited.status, 200, "beta's chart becomes alpha's");
  const survivor = [alpha, beta].sort(older)[0].songId;
  const hidden = survivor === alpha.songId ? beta.songId : alpha.songId;
  const collapsed = [survivor, gamma.songId];
  const saturdayHeld = await phoneTakes(saturday, saturdayBefore.packRev, "the collapse");
  const sundayHeld = await phoneTakes(sunday, sundayBefore.packRev, "the collapse on Sunday");
  assert.deepEqual([saturdayHeld.songIds, sundayHeld.songIds], [collapsed, collapsed], "both phones hold the collapsed list");

  const sundaySongs = await terry.call("/api/bands/gig/songs", { bandId, gigId: sunday, songIds: [gamma.songId, survivor] });
  assert.equal(sundaySongs.status, 200, `Sunday's setSongs drops the hidden id (${JSON.stringify(sundaySongs.body)})`);
  const sundayView = sundaySongs.body as GigView;
  assert.deepEqual(sundayView.songIds, [gamma.songId, survivor], "Sunday plays the reordered survivor list");
  assert.ok(sundayView.packRev > sundayHeld.packRev, `setSongs raises the pack rev (${sundayHeld.packRev} -> ${sundayView.packRev})`);
  assert.equal(phoneSkipsPack(sundayHeld.packRev, sundayView.packRev), false, "setSongs: the phone fetches");
  const sundayFresh = await downloaded(sunday);
  assert.equal(sundayFresh.packRev, sundayView.packRev, "Sunday's pack carries the rev the page asked for");
  assert.deepEqual(sundayFresh.songIds, sundayView.songIds, "Sunday's pack plays the new order");
  assert.equal(phoneSkipsPack(sundayFresh.packRev, sundayView.packRev), true, "setSongs: once that pack is held, the page stops fetching");

  const saturdaySongs = await terry.call("/api/bands/gig/songs", { bandId, gigId: saturday, songIds: [gamma.songId, survivor, hidden] });
  assert.equal(saturdaySongs.status, 200, `Saturday's setSongs reorders the collapsed set (${JSON.stringify(saturdaySongs.body)})`);
  const moved = await phoneTakes(saturday, saturdayHeld.packRev, "setSongs while the collapse remains");
  assert.deepEqual(moved.songIds, [gamma.songId, survivor], "Saturday plays gamma then the survivor");

  const restored = await terry.call("/api/bands/library/edit-song", { bandId, songId: beta.songId, base: (edited.body as { rev: number }).rev, song: { chordpro: betaSong } });
  assert.equal(restored.status, 200, "beta's chart is its own again");
  const ended = await phoneTakes(saturday, moved.packRev, "the collapse ending");
  assert.deepEqual(ended.songIds, [gamma.songId, survivor, hidden], "ending the collapse plays the hidden row again");
  assert.equal((await shown(sunday)).packRev, sundayFresh.packRev, "Sunday's rev stays put when its played ids do not change");

  const lined = await terry.call("/api/bands/gig/lineup", { bandId, gigId: saturday, lineup: [terry.userId] });
  assert.equal(lined.status, 200, `Terry takes Mike off Saturday (${JSON.stringify(lined.body)})`);
  const lineView = lined.body as GigView & { gig: { lineup: string[] } };
  assert.deepEqual(lineView.gig.lineup, [terry.userId], "the lineup change is stored");
  assert.deepEqual(lineView.songIds, ended.songIds, "the lineup change does not change the played ids");
  assert.ok(lineView.packRev > ended.packRev, `the lineup change raises the pack rev (${ended.packRev} -> ${lineView.packRev})`);
  assert.equal(phoneSkipsPack(ended.packRev, lineView.packRev), false, "lineup change: the phone fetches");
  const lineHeld = await downloaded(saturday);
  assert.equal(lineHeld.packRev, lineView.packRev, "the pack carries the lineup's rev");
  assert.deepEqual(lineHeld.songIds, ended.songIds, "and the same songs");
  assert.equal((await shown(saturday)).packRev, lineView.packRev, "reading again keeps the lineup's rev");
  assert.equal(phoneSkipsPack(lineHeld.packRev, lineView.packRev), true, "lineup change: once that pack is held, the page stops fetching");
  pass("a collapsed pack rev keeps rising through setSongs, the collapse ending, and a lineup change");
}

async function notesFollowSurvivor(terry: Player) {
  const { bandId, survivor, hidden } = await collapsedPair(terry);
  const added = await terry.call("/api/bands/notes/add", { bandId, songId: hidden, body: "Note on the hidden row", noteId: "note_hidden_row_01" });
  assert.equal(added.status, 200, `the note is stored on the hidden row (${JSON.stringify(added.body)})`);
  assert.equal((added.body as { songId: string }).songId, hidden, "the note row still names the hidden song");
  const onSurvivor = await terry.call("/api/bands/notes/list", { bandId, songId: survivor });
  const notes = onSurvivor.body.notes as { songId: string; body: string }[];
  assert.deepEqual(
    notes.map((note) => note.body),
    ["Note on the hidden row"],
    "the survivor's notes include the hidden row's note",
  );
  assert.equal(notes[0].songId, hidden, "listing the survivor does not rewrite the note onto it");
  const lib = await library(terry, bandId);
  assert.equal(lib.aliases?.[hidden], survivor, "the library names the survivor for the collapsed id");
  pass("a collapsed id resolves to the survivor, and that row's notes show on the survivor");
}

const api = await startApi({ PASSWORD_PEPPER });
try {
  const shared = await reproBandDupes(api.base, TEST_ORIGIN);
  pass("sharing one chart private, public, public keeps one row and the Private choice");
  await perSharer(api.base, TEST_ORIGIN, shared);
  await collapseExisting(shared.terry);
  await retrySameShareId(shared.terry, shared.bandId);
  sameChartHint();
  await importKeepsBothRows(shared.terry);
  await gigPlaysSurvivor(shared.terry);
  await phonePicksUpCollapsedPack(shared.terry);
  await packRevMonotonic(shared.terry);
  await notesFollowSurvivor(shared.terry);
} finally {
  await api.worker.dispose();
}

let apiBase = "";
const site = await openSite(root, "check-band-song-dupes", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
try {
  await uiChecks(site, origin);
} finally {
  await site.close();
  await worker.dispose();
}
console.log("check:band-song-dupes passed");
