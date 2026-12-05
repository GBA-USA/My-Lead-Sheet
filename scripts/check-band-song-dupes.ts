import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import type { BandLibrary, BandSetlist } from "../src/band-library-model.ts";
import { startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { appShareBody, chartText, reproBandDupes } from "./repro-band-dupes.ts";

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
  await app.library();
  await app.signUp("Sam Rivera");
  await app.openBands();
  await view("list");
  await app.type("New band", "Night Band");
  await app.click("Create band");
  await view("band");
  await app.click("Songs", `document.querySelector(".band-tabs")`);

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
}

const api = await startApi({ PASSWORD_PEPPER });
try {
  const shared = await reproBandDupes(api.base, TEST_ORIGIN);
  pass("sharing one chart private, public, public keeps one row and the Private choice");
  await perSharer(api.base, TEST_ORIGIN, shared);
  await collapseExisting(shared.terry);
  await retrySameShareId(shared.terry, shared.bandId);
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
