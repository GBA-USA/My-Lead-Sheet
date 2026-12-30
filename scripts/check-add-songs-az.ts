import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { BandSetlist, SongContent, WireBandSong } from "../src/band-library-model.ts";
import { appPage, returningPhone, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { bandPageReady, openBandSection } from "./nav-band.ts";

/**
 * check:add-songs-az: the three Add songs lists (a band setlist's sheet, a setlist in Mine, the band's Songs) read A to Z
 * as My Songs does, a search keeps that order, picked songs go in as tapped, and the band sheet's search field stays 44 px.
 *
 * The built app runs in headless Chrome against a small band server in this file, so every band song's id is known.
 * SHOTS=<folder> saves the screenshots.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const shots = process.env.SHOTS;
const HIT_PX = 44;
const SLOWER_MS = 50;

let failures = 0;
async function check(name: string, run: () => Promise<string | void>) {
  try {
    const said = await run();
    console.log(`ok   ${name}${said ? ` (${said})` : ""}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.replace(/\s*\n\s*/g, " ").slice(0, 400) : String(error)}`);
  }
}

// ---------------------------------------------------------------- The songs, stored out of order in every case

const content = (title: string, artist: string, tempo = 90): SongContent => ({
  title,
  artist,
  keyLabel: "C major",
  keyRoot: "C",
  keyMode: "major",
  keyNote: "",
  tempo,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: null,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [{ heading: "Verse 1", lines: [{ chords: "C", lyrics: "one short line" }] }],
});

const STORED: [title: string, artist: string][] = [
  ["Zebra Crossing", "Night Bus"],
  ["cedar Creek", "Maple Trio"],
  ["Banana Boat", "Dock Four"],
  ["amber Road", "Lantern Set"],
  ["10,000 Reasons", "Matt Lane"],
  ["2 Become 1", "Five Up"],
  ["Édith", "Rue Seven"],
  ["Edna", "Rue Seven"],
  ["Edith", "Rue Seven"],
  ["To The Door", "Hinge"],
  ["The Mill", "Hinge"],
  ["Take It Slow", "Hinge"],
  ["Hallelujah", "Zed Park"],
  ["Hallelujah", "Ann Ash"],
  ["the river bend", "Oxbow"],
  ["River Song", "Oxbow"],
  ["Old River", "Oxbow"],
  ["Violet Hour", "Dusk"],
  ["Golden Hour", "Dusk"],
  ["Paper Kite", "Dusk"],
];

/** Written out by hand from the brief, not worked out by the app's own sort. */
const A_TO_Z = [
  "2 Become 1 | Five Up",
  "10,000 Reasons | Matt Lane",
  "amber Road | Lantern Set",
  "Banana Boat | Dock Four",
  "cedar Creek | Maple Trio",
  "Edith | Rue Seven",
  "Édith | Rue Seven",
  "Edna | Rue Seven",
  "Golden Hour | Dusk",
  "Hallelujah | Ann Ash",
  "Hallelujah | Zed Park",
  "Old River | Oxbow",
  "Paper Kite | Dusk",
  "River Song | Oxbow",
  "Take It Slow | Hinge",
  "The Mill | Hinge",
  "the river bend | Oxbow",
  "To The Door | Hinge",
  "Violet Hour | Dusk",
  "Zebra Crossing | Night Bus",
];
const CASES: { name: string; wanted: string[] }[] = [
  { name: "mixed-case titles", wanted: ["amber Road | Lantern Set", "Banana Boat | Dock Four", "cedar Creek | Maple Trio"] },
  { name: "accented titles", wanted: ["Edith | Rue Seven", "Édith | Rue Seven", "Edna | Rue Seven"] },
  { name: "The titles under T", wanted: ["Take It Slow | Hinge", "The Mill | Hinge", "To The Door | Hinge"] },
  { name: "numbered titles", wanted: ["2 Become 1 | Five Up", "10,000 Reasons | Matt Lane"] },
  { name: "same title, two artists", wanted: ["Hallelujah | Ann Ash", "Hallelujah | Zed Park"] },
  { name: "all twenty songs", wanted: A_TO_Z },
];
const RIVERS = ["Old River | Oxbow", "River Song | Oxbow", "the river bend | Oxbow"];

const OPENER = "Opening Number";
const TWIN = "Same Song | Twin Pines";
const OWN = [
  ...STORED.map(([title, artist], i) => ({ id: 801 + i, ...content(title, artist) })),
  // One title and one artist twice: only the id is left to order by, and each has its own tempo to be told apart.
  { id: 852, ...content("Same Song", "Twin Pines", 72) },
  { id: 851, ...content("Same Song", "Twin Pines", 71) },
];

// ---------------------------------------------------------------- The band server

const ME = { userId: "u_add_songs_az", handle: "pat", displayName: "Pat Bass", ways: [] };
const BAND = "band_AddSongsAz000000000";
const SET = "setlist_friday";
const shared = { sharedBy: "u_other", sharedByName: "Mona Lane", sharedAt: 1, updatedAt: 1, rev: 1, sharedAs: "public" as const, canSendOn: true, canEdit: true };
const bandId = (title: string, artist = "") => `song_${String(STORED.findIndex((item) => item[0] === title && item[1] === artist) + 1).padStart(2, "0")}`;
const band = {
  songs: [["Opening Number", "House"] as [string, string], ...STORED].map(([title, artist], i): WireBandSong => ({ ...shared, songId: `song_${String(i).padStart(2, "0")}`, song: content(title, artist) })),
  setlist: { ...shared, setlistId: SET, name: "Friday Set", songIds: ["song_00"], tags: [] } as BandSetlist,
  /** The tempo in each song a phone sent, and the song ids of each setlist edit, as they came in. */
  sent: [] as { title: string; tempo: number }[],
  edits: [] as string[][],
};

let backupRev = 0;
async function bodyOf(request: IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

const server = createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const body = await bodyOf(request);
  const reply = (status: number, answer: unknown) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(js(answer));
  };
  switch (path) {
    case "/api/me":
      return reply(200, { account: ME });
    case "/api/auth/config":
      return reply(200, { google: false, password: true, accountRequired: false });
    case "/api/backup":
      backupRev += 1;
      return reply(200, { rev: backupRev, rows: (body.changes ?? []).map(({ key, value }: { key: string; value: unknown }) => ({ key, value, rev: backupRev })), counts: {} });
    case "/api/chat":
      return reply(200, { chats: [] });
    case "/api/bands":
      return reply(200, { bands: [{ bandId: BAND, name: "Porch Band", role: "admin", members: 2, setlists: 1 }] });
    case "/api/bands/open":
      return reply(200, { bandId: BAND, name: "Porch Band", role: "admin", scrollWithLeader: false, members: [{ userId: ME.userId, name: ME.displayName, role: "admin" }] });
    case "/api/bands/library":
      return reply(200, { songs: band.songs, setlists: [band.setlist], aliases: {} });
    case "/api/bands/library/share-song": {
      const text = String(body.song.chordpro);
      const title = /\{title:\s*(.+?)\}/.exec(text)?.[1] ?? "";
      band.sent.push({ title, tempo: Number(/\{tempo:\s*(\d+)/.exec(text)?.[1]) });
      const made: WireBandSong = { ...shared, sharedBy: ME.userId, songId: `song_new_${band.sent.length}`, song: body.song };
      band.songs.push(made);
      return reply(200, made);
    }
    case "/api/bands/library/edit-setlist":
      band.edits.push(body.songIds);
      band.setlist = { ...band.setlist, rev: band.setlist.rev + 1, songIds: body.songIds };
      return reply(200, band.setlist);
    case "/api/bands/gig/list":
      return reply(200, { gigs: [], past: [] });
    case "/api/bands/gig/live":
      return reply(200, { gigs: [] });
    case "/api/shares/live":
      return reply(200, { live: [] });
    default:
      return reply(404, { error: "not-found" });
  }
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
const apiBase = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

const site = await openSite(root, "check-add-songs-az", () => apiBase, process.platform === "win32" ? ["--no-sandbox"] : []);

/** One of the lists under test: how to open it from its screen, and how its rows and search field are found. */
type List = { name: string; rows: string; field: string; goTo(): Promise<void>; add: string; close: string; noMatch: string };

try {
  await returningPhone(site, ME.userId);
  const app = await appPage(site);
  const origin = site.origin.replace("127.0.0.1", "localhost");
  const page = <T>(expression: string) => site.evaluate<T>(expression);
  const byText = (words: string, within: string) => `[...document.querySelectorAll(${js(`${within} button`)})].find((b) => (b.getAttribute("aria-label") ?? b.textContent).trim() === ${js(words)} && !b.disabled)`;
  const tap = async (find: string, what: string) => {
    await app.until(`!!${find}`, what);
    await page(`${find}.click()`);
  };
  const goTo = (hash: string) => page(`void (location.hash = ${js(hash)})`);
  const reload = async () => {
    await site.send("Page.reload");
    await app.library();
  };
  /** Puts these songs and one setlist in My Songs beside the built-in ones, as an earlier visit left them. */
  const store = async (songs: object[]) => {
    await page(`(() => {
      const library = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
      library.songs = [...library.songs.filter((song) => song.id < 800), ...${js(songs)}];
      library.setlists = [...library.setlists.filter((set) => set.id !== 901), { id: 901, name: "Case Set", songIds: [1] }];
      library.lastSongId = 9000;
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(library));
    })()`);
    await reload();
  };
  const type = async (field: string, text: string) => {
    await page(`(() => { const el = document.querySelector(${js(field)}); el.focus(); el.select(); })()`);
    if (text) await site.send("Input.insertText", { text });
    else await page(`(() => { const el = document.querySelector(${js(field)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ""); el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await settle(80);
  };
  /** Each row as "title | artist", from the top. */
  const readRows = (rows: string) =>
    page<string[]>(`[...document.querySelectorAll(${js(rows)})].map((row) => {
      const title = row.querySelector(".song-title");
      return title ? title.textContent + " | " + (row.querySelector(".song-artist")?.textContent ?? "") : row.firstChild.textContent + " | " + row.querySelector("small").textContent;
    })`);

  const PICKER = ".band-song-picker";
  const openBandSet = async () => {
    await goTo("#/songs");
    await app.until(`!document.querySelector(".shared-setlist-open")`, "the setlist to close");
    await goTo(`#/band/${BAND}?s=setlists&set=${SET}`);
    await tap(byText("Edit", ".band-setlist-view"), "Edit on the band setlist");
    await app.until(`!!${byText("+ Add songs", ".band-setlist-view")}`, "+ Add songs on the band setlist");
  };
  const bandSheet = { field: `${PICKER} input[type=search]`, goTo: openBandSet, add: byText("+ Add songs", ".band-setlist-view"), close: byText("Close", PICKER), noMatch: "No songs match." };
  const IN_BAND: List = { ...bandSheet, name: "band setlist, In this band", rows: `${PICKER} section[aria-label="In this band"] li` };
  const MINE: List = { ...bandSheet, name: "band setlist, My Songs", rows: `${PICKER} section[aria-label="My Songs"] li` };
  const BUILDER: List = {
    name: "setlist in Mine",
    rows: ".setlist-picker-list li",
    field: ".setlist-picker-input",
    goTo: async () => {
      await goTo("#/songs");
      await app.until(`!document.querySelector(".setlist-builder")`, "the setlist to close");
      await goTo("#/setlists");
      await tap(`document.querySelector('section.setlist[aria-label="Case Set"] .setlist-head button')`, "Case Set");
      await app.until(`!!${byText("+ Add songs", ".setlist-builder")}`, "+ Add songs on Case Set");
    },
    add: byText("+ Add songs", ".setlist-builder"),
    close: `document.querySelector(".setlist-builder-back")`,
    noMatch: "No songs match.",
  };
  const BAND_SONGS: List = {
    name: "band Songs",
    rows: ".band-library-pick-row",
    field: ".band-library-pick input",
    goTo: async () => {
      await goTo(`#/band/${BAND}`);
      await app.until(bandPageReady(BAND), "the band page");
      await openBandSection(site, BAND, "Songs");
      await app.until(`!!${byText("+ Add songs", ".band-page")}`, "+ Add songs on the band's Songs");
    },
    add: byText("+ Add songs", ".band-page"),
    close: byText("Cancel", ".band-library-pick"),
    noMatch: 'No songs match "zzqx"',
  };
  const open = async (list: List) => {
    await list.goTo();
    await tap(list.add, `+ Add songs, ${list.name}`);
    await app.until(`document.querySelectorAll(${js(list.rows)}).length > 0`, `songs, ${list.name}`);
  };
  const close = (list: List) => tap(list.close, `a way out, ${list.name}`);

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.library();
  // A phone that signed in before already backs up to its account.
  await page(`localStorage.setItem("leadSheetsBackupV2", ${js(js({ account: ME.userId, pulled: 0, synced: {}, at: null }))})`);
  await store(OWN);
  await app.until(`document.querySelectorAll(".song-list .song-title").length > 30`, "My Songs");
  const mySongs = await readRows(".song-list .song-row");

  // ---------------------------------------------------------------- A to Z in every list

  for (const list of [IN_BAND, MINE, BUILDER, BAND_SONGS]) {
    await open(list);
    const rows = await readRows(list.rows);
    for (const { name, wanted } of CASES) {
      await check(`${name} · ${list.name}`, async () => {
        assert.deepEqual(rows.filter((row) => wanted.includes(row)), wanted);
      });
    }
    if (list !== IN_BAND) await check(`same order as My Songs · ${list.name}`, async () => assert.deepEqual(rows, mySongs));
    await check(`a search finding three songs keeps A to Z · ${list.name}`, async () => {
      await type(list.field, "river");
      assert.deepEqual(await readRows(list.rows), RIVERS);
    });
    await check(`a search with no match · ${list.name}`, async () => {
      await type(list.field, "zzqx");
      assert.equal(await page(`document.querySelectorAll(${js(list.rows)}).length`), 0, "no rows");
      assert.ok(await page<boolean>(`[...document.querySelectorAll(".account-note")].some((el) => el.textContent.trim() === ${js(list.noMatch)})`), `the words ${list.noMatch}`);
      await type(list.field, "");
      assert.equal(await page(`document.querySelectorAll(${js(list.rows)}).length`), rows.length, "every row back");
      assert.deepEqual(await app.errors(), []);
    });
    await close(list);
  }

  // ---------------------------------------------------------------- The band sheet's search field, at five sizes in both themes

  if (shots) mkdirSync(shots, { recursive: true });
  const grounds: string[] = [];
  for (const theme of ["stage", "day"]) {
    await page(`localStorage.setItem("leadSheetsTheme", ${js(theme)})`);
    await reload();
    await open(IN_BAND);
    grounds.push(await page<string>(`getComputedStyle(document.querySelector(${js(PICKER)})).backgroundColor`));
    for (const [width, height] of [[360, 640], [390, 844], [768, 1024], [1024, 768], [1280, 800]]) {
      await check(`search field at least ${HIT_PX} px, first three songs A to Z, no sideways scroll · ${width}x${height} ${theme}`, async () => {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 1024 });
        await page("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
        if (shots) await app.shot(join(shots, `add-songs-${width}-${theme}.png`));
        const seen = await page<{ field: number; hit: boolean; wide: number[]; first: string[]; inView: boolean }>(`(() => {
          const sheet = document.querySelector(${js(PICKER)});
          const field = document.querySelector(${js(bandSheet.field)});
          const box = field.getBoundingClientRect();
          const at = (y) => document.elementFromPoint(box.x + box.width / 2, y) === field;
          const rows = [...document.querySelectorAll(${js(IN_BAND.rows)})].slice(0, 3);
          const wide = [document.documentElement, sheet, sheet.querySelector(".band-song-picker-lists")];
          return {
            field: box.height,
            hit: at(box.top + 2) && at(box.bottom - 2),
            wide: wide.map((el) => el.scrollWidth - el.clientWidth),
            first: rows.map((row) => row.querySelector(".song-title").textContent),
            inView: rows.every((row) => row.getBoundingClientRect().bottom <= innerHeight),
          };
        })()`);
        assert.ok(seen.field >= HIT_PX, `the field is ${seen.field} px tall`);
        assert.ok(seen.hit, "a tap at its top and bottom edge lands on the field");
        assert.deepEqual(seen.first, ["2 Become 1", "10,000 Reasons", "amber Road"]);
        assert.ok(seen.inView, "the three titles are on screen");
        assert.deepEqual(seen.wide, [0, 0, 0], "no sideways scroll");
        return `${seen.field} px`;
      });
    }
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await close(IN_BAND);
  }
  await check("both themes were drawn", async () => assert.notEqual(grounds[0], grounds[1]));

  // ---------------------------------------------------------------- Picked songs go in as tapped, and equal rows by id

  const tick = async (list: List, row: string, nth = 0) => {
    const box = `[...document.querySelectorAll(${js(list.rows)})].filter((li) => li.querySelector(".song-title").textContent + " | " + li.querySelector(".song-artist").textContent === ${js(row)})[${nth}]?.querySelector("input")`;
    await tap(box, `${row} in ${list.name}`);
  };
  await check("picked songs go in as tapped · band setlist", async () => {
    await open(MINE);
    await tick(IN_BAND, "Zebra Crossing | Night Bus");
    await tick(MINE, "cedar Creek | Maple Trio");
    await tick(IN_BAND, "amber Road | Lantern Set");
    await tap(byText("Add", PICKER), "Add");
    await app.until(`!document.querySelector(${js(PICKER)})`, "the sheet to close");
    await app.until(`document.querySelector(".band-setlist-saving [role=status]")?.textContent === "Saved"`, "Saved");
    assert.deepEqual(band.edits, [["song_00", bandId("Zebra Crossing", "Night Bus"), "song_new_1", bandId("amber Road", "Lantern Set")]]);
  });
  await check("same title and artist, by song id · band setlist, My Songs", async () => {
    band.sent.length = 0;
    await open(MINE);
    assert.equal((await readRows(MINE.rows)).filter((row) => row === TWIN).length, 2);
    await tick(MINE, TWIN, 0);
    await tick(MINE, TWIN, 1);
    await tap(byText("Add", PICKER), "Add");
    await app.until(`!document.querySelector(${js(PICKER)})`, "the sheet to close");
    assert.deepEqual(band.sent.map((song) => song.tempo), [71, 72]);
  });
  await check("picked songs go in as tapped, equal rows by song id · setlist in Mine", async () => {
    await open(BUILDER);
    for (const [row, nth] of [["cedar Creek | Maple Trio", 0], [TWIN, 0], [TWIN, 1], ["amber Road | Lantern Set", 0]] as const) await tick(BUILDER, row, nth);
    await tap(byText("Add", ".setlist-builder"), "Add");
    await app.until(`!document.querySelector(".setlist-picker")`, "the list to close");
    const refs = await page<unknown>(`(() => { const set = JSON.parse(localStorage.getItem("leadSheetsLibraryV2")).setlists.find((item) => item.id === 901); return set.refs ?? set.songIds.map((id) => "local/" + id); })()`);
    assert.deepEqual(refs, [1, 802, 851, 852, 804].map((id) => `local/${id}`));
  });
  await check("picked songs go in as tapped, equal rows by song id · band Songs", async () => {
    band.sent.length = 0;
    for (const row of ["cedar Creek | Maple Trio", TWIN, "amber Road | Lantern Set"]) {
      await open(BAND_SONGS);
      const at = (await readRows(BAND_SONGS.rows)).indexOf(row);
      const before = band.sent.length;
      await tap(`document.querySelectorAll(${js(BAND_SONGS.rows)})[${at}]`, row);
      await tap(`[...document.querySelectorAll(".band-library-share button")].find((b) => b.textContent.startsWith("Private"))`, "Private");
      await tap(byText("Share", ".band-library-share"), "Share");
      await app.until(`!!${BAND_SONGS.add}`, "the band's Songs again");
      assert.equal(band.sent.length, before + 1, "one song sent");
    }
    assert.deepEqual(band.sent, [{ title: "cedar Creek", tempo: 90 }, { title: "Same Song", tempo: 71 }, { title: "amber Road", tempo: 90 }]);
  });

  // ---------------------------------------------------------------- 2,000 songs
  // "Without" is the same screen with every comparison answering "equal", which leaves the list as stored: what base draws.

  const MANY = 2000;
  const WORDS = ["amber", "Birch", "cedar", "Dune", "echo", "Fern", "gale", "Harbor"];
  const many = Array.from({ length: MANY }, (_, i) => {
    const n = (i * 7919) % MANY;
    return { id: 1001 + i, ...content(`${WORDS[n % 8]} ${n}`, `Artist ${n % 40}`) };
  });
  const inOrder = many.map((song) => song.title).sort((a, b) => WORDS.indexOf(a.split(" ")[0]) - WORDS.indexOf(b.split(" ")[0]) || Number(a.split(" ")[1]) - Number(b.split(" ")[1]));
  await store(many);
  // The phone backs the new songs up first, so that work is not in the times.
  await app.until(`Object.keys(JSON.parse(localStorage.getItem("leadSheetsBackupV2")).synced).filter((key) => key.startsWith("leadSheetsSong.")).length >= ${MANY}`, "the new songs' backup", 20000);
  await page(`(() => {
    const real = Object.getOwnPropertyDescriptor(Intl.Collator.prototype, "compare").get;
    Object.defineProperty(Intl.Collator.prototype, "compare", { configurable: true, get() { return window.__asStored ? () => 0 : real.call(this); } });
    const realLocale = String.prototype.localeCompare;
    String.prototype.localeCompare = function (...rest) { return window.__asStored ? 0 : realLocale.apply(this, rest); };
  })()`);
  const wasMany = new Set(inOrder);
  const manyRows = async (list: List) => (await readRows(list.rows)).map((row) => row.split(" | ")[0]).filter((title) => wasMany.has(title));
  for (const list of [MINE, BUILDER, BAND_SONGS]) {
    await check(`2,000 songs open no more than ${SLOWER_MS} ms slower than unsorted · ${list.name}`, async () => {
      await list.goTo();
      const took = { sorted: [] as number[], stored: [] as number[] };
      const orders: Record<"sorted" | "stored", string> = { sorted: "", stored: "" };
      // Round 0 warms the page up and is where each order is read; the eleven after it are timed, taking turns.
      for (let round = 0; round < 12; round += 1) {
        for (const way of round % 2 ? (["sorted", "stored"] as const) : (["stored", "sorted"] as const)) {
          await page(`window.__asStored = ${way === "stored"}`);
          const ms = await page<number>(`(async () => {
            await new Promise(requestIdleCallback);
            const button = ${list.add};
            const drawn = () => document.querySelectorAll(${js(list.rows)}).length >= ${MANY};
            const from = performance.now();
            button.click();
            for (let i = 0; i < 200 && !drawn(); i += 1) await (i < 10 ? Promise.resolve() : new Promise(requestAnimationFrame));
            if (!drawn()) return -1;
            document.querySelector(${js(list.rows)}).getBoundingClientRect();
            return performance.now() - from;
          })()`);
          assert.ok(ms >= 0, "every row is drawn");
          if (round === 0) orders[way] = js(await manyRows(list));
          else took[way].push(ms);
          await close(list);
          await app.until(`!!${list.add}`, "+ Add songs again");
        }
      }
      const middle = (all: number[]) => [...all].sort((a, b) => a - b)[(all.length - 1) / 2];
      // Each sorted turn against the stored turn beside it, so a busy moment on the machine lands on both.
      const slower = middle(took.sorted.map((ms, i) => ms - took.stored[i]));
      const ranges = (["sorted", "stored"] as const).map((way) => `${way} ${middle(took[way]).toFixed(0)} ms, ${Math.min(...took[way]).toFixed(0)}-${Math.max(...took[way]).toFixed(0)}`).join("; ") + `; slower by ${slower.toFixed(0)} ms`;
      assert.ok(orders.sorted === js(inOrder), `the 2,000 songs are not A to Z (${ranges})`);
      assert.ok(orders.stored === js(many.map((song) => song.title)), "the unsorted turn draws the stored order");
      assert.ok(slower <= SLOWER_MS, ranges);
      return ranges;
    });
  }

  // ---------------------------------------------------------------- The lists on their own: no songs at all, and band songs with equal names
  // The app always holds the built-in songs, so a phone with none is drawn from the same components over an empty data/library.json.

  const bundle = await build({
    stdin: {
      contents: `
        import { createElement } from "react";
        import { createRoot } from "react-dom/client";
        import { BandSongPicker } from "./src/band-song-picker.tsx";
        import { BandLibraryTab } from "./src/band-library.tsx";
        import { SetlistBuilder } from "./src/setlist-builder.tsx";
        const parts = { BandSongPicker, BandLibraryTab, SetlistBuilder };
        let root;
        window.__draw = (name, props) => {
          root?.unmount();
          document.body.replaceChildren(document.createElement("div"));
          root = createRoot(document.body.firstChild);
          root.render(createElement(parts[name], props));
        };`,
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    logLevel: "silent",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "no-built-in-songs", setup: (on) => on.onLoad({ filter: /[\\/]data[\\/]library\.json$/ }, () => ({ contents: '{"songs":[],"setlists":[]}', loader: "json" })) }],
  });
  // Any page of this address will do: it shares the phone's storage and runs none of the app.
  await site.send("Page.navigate", { url: `${origin}/data/library.json` });
  await app.until(`location.pathname === "/data/library.json" && document.readyState === "complete"`, "a page without the app");
  await page(`localStorage.clear(); localStorage.setItem("leadSheetsBackupV2", ${js(js({ account: ME.userId }))}); true`);
  await page(`${bundle.outputFiles[0].text}; true`);
  const draw = (name: string, props: string) => page(`void window.__draw(${js(name)}, ${props})`);
  const sheetProps = (bandSongs: object[], onAdd = "() => {}") =>
    `{ me: ${js(ME.userId)}, band: { bandId: ${js(BAND)}, name: "Porch Band" }, choice: "public", songIds: [], bandSongs: ${js(bandSongs)}, onAdd: ${onAdd}, onClose: () => {} }`;

  await check("no songs at all · band setlist", async () => {
    await draw("BandSongPicker", sheetProps([]));
    await app.until(`document.querySelector(".band-song-picker [role=status]")?.textContent === "No songs to add yet."`, "No songs to add yet.");
    assert.equal(await page(`document.querySelectorAll(".band-song-picker li").length`), 0);
    assert.deepEqual(await app.errors(), []);
  });
  await check("no songs at all · setlist in Mine", async () => {
    await draw("SetlistBuilder", `{ target: { kind: "edit", id: 1 }, setlists: [{ id: 1, name: "Empty", songRefs: [] }], songs: [], onClose: () => {} }`);
    await tap(byText("+ Add songs", ".setlist-builder"), "+ Add songs");
    await app.until(`document.querySelector(".setlist-picker [role=status]")?.textContent.trim() === "My Songs has no songs yet."`, "My Songs has no songs yet.");
    assert.deepEqual(await app.errors(), []);
  });
  await check("no songs at all · band Songs", async () => {
    await draw("BandLibraryTab", `{ band: { bandId: ${js(BAND)}, name: "Porch Band", role: "admin", members: [], scrollWithLeader: false }, me: ${js(ME.userId)}, library: { songs: [], setlists: [] }, reload: async () => {}, busy: false, run: () => {}, notify: () => {}, onOpenSong: () => {}, onError: () => {} }`);
    await tap(byText("+ Add songs", "body"), "+ Add songs");
    await app.until(`!!document.querySelector(".band-library-pick input")`, "Find a song");
    assert.equal(await page(`document.querySelectorAll(".band-library-pick-row").length`), 0);
    assert.deepEqual(await app.errors(), []);
  });
  await check("same title and artist, by song id · band setlist, In this band", async () => {
    const twin = (songId: string) => ({ songId, song: content("Same Song", "Twin Pines") });
    await draw("BandSongPicker", sheetProps([twin("song_c"), { songId: "song_z", song: content("Amber", "Dusk") }, twin("song_a"), twin("song_b")], "(songs) => { window.__added = songs.map((item) => item.songId); }"));
    await app.until(`document.querySelectorAll(".band-song-picker li input").length === 4`, "four band songs");
    // Ticked from the top down, so what goes in is the order on screen.
    await page(`document.querySelectorAll(".band-song-picker li input").forEach((box) => box.click())`);
    await tap(byText("Add", PICKER), "Add");
    await app.until(`!!window.__added`, "the picked songs");
    assert.deepEqual(await page(`window.__added`), ["song_z", "song_a", "song_b", "song_c"]);
  });
} catch (error) {
  failures += 1;
  console.log(`FAIL the run stopped early: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
} finally {
  await site.close();
  server.closeAllConnections();
  server.close();
}

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");
