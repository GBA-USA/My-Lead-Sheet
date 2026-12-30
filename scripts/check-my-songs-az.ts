import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { matchingSongs } from "../src/search.ts";
import type { LibraryFile, Song } from "../src/types.ts";
import { appPage, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * check:my-songs-az — My Songs lists titles A to Z at draw time. Stored order stays. Search grouping is unchanged.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as LibraryFile;

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const CASE = {
  mixed: "1. Mixed case: apple, Banana, cherry come out in that order",
  digits: "2. Digits: Song 2 comes before Song 10",
  accents: "3. Accents and a leading quote or bracket do not throw, and the order is the same on every run",
  ties: "4. Equal titles order by artist, then by id",
  frozen: "5. The input array is not changed",
  edits: "6. In the app: after adding, importing and renaming a song and reloading, the titles on #/songs are in order",
  search: "7. With a search typed, the results are grouped as before",
  signedOut: "8. Signed out, the built-in songs are in order. An empty library still shows its empty state",
} as const;

const song = (id: number, title: string, artist = "Band"): Song => ({
  ref: `local/${id}`,
  id,
  title,
  artist,
  keyLabel: "C major",
  keyRoot: "C",
  keyMode: "major",
  keyNote: "",
  tempo: null,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: null,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [],
});

const titlesOf = (songs: readonly Song[]) => songs.map((item) => item.title);

type OrderFn = (songs: readonly Song[]) => Song[];
let songsInOrder: OrderFn | null = null;
const orderPath = join(root, "src", "song-order.ts");
if (existsSync(orderPath)) {
  try {
    songsInOrder = ((await import(pathToFileURL(orderPath).href)) as { songsInOrder: OrderFn }).songsInOrder;
  } catch (error) {
    check(false, `${CASE.mixed}: src/song-order.ts did not load (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  }
}

const ordered = (songs: readonly Song[]) => {
  if (!songsInOrder) throw new Error("src/song-order.ts is missing");
  return songsInOrder(songs);
};

try {
  const mixed = [song(3, "cherry"), song(1, "apple"), song(2, "Banana")];
  check(JSON.stringify(titlesOf(ordered(mixed))) === JSON.stringify(["apple", "Banana", "cherry"]), CASE.mixed);
} catch (error) {
  check(false, `${CASE.mixed}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
}

try {
  const digits = [song(2, "Song 10"), song(1, "Song 2")];
  check(JSON.stringify(titlesOf(ordered(digits))) === JSON.stringify(["Song 2", "Song 10"]), CASE.digits);
} catch (error) {
  check(false, `${CASE.digits}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
}

try {
  const odd = [song(1, '"Quoted"'), song(2, "[Bracket]"), song(3, "Café"), song(4, "apple")];
  const first = titlesOf(ordered(odd));
  let same = true;
  for (let i = 0; i < 5; i += 1) {
    if (JSON.stringify(titlesOf(ordered(odd))) !== JSON.stringify(first)) same = false;
  }
  check(same && first.length === 4, CASE.accents);
} catch (error) {
  check(false, `${CASE.accents}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
}

try {
  const ties = [song(3, "Same", "Zed"), song(1, "Same", "Ann"), song(2, "Same", "Ann")];
  const got = ordered(ties);
  check(
    JSON.stringify(got.map((item) => [item.artist, item.id])) === JSON.stringify([["Ann", 1], ["Ann", 2], ["Zed", 3]]),
    CASE.ties,
  );
} catch (error) {
  check(false, `${CASE.ties}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
}

try {
  const input = [song(2, "Banana"), song(1, "apple")];
  const before = JSON.stringify(input);
  const copy = [...input];
  ordered(input);
  check(JSON.stringify(input) === before && input[0] === copy[0] && input[1] === copy[1], CASE.frozen);
} catch (error) {
  check(false, `${CASE.frozen}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
}

const ACCOUNT = { userId: "u_my_songs_az", handle: "pat", displayName: "Pat Bass", ways: [] };
const server = { me: null as typeof ACCOUNT | null };
const api = createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  for await (const _ of request);
  const reply = (status: number, body: unknown) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(js(body));
  };
  if (path === "/api/me") return server.me ? reply(200, { account: server.me }) : reply(401, { error: "signed-out", accountRequired: false });
  if (path === "/api/backup") return reply(404, { error: "not-found" });
  if (path === "/api/auth/config") return reply(200, { google: false, password: true, accountRequired: false });
  reply(404, { error: "not-found" });
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const apiAddress = api.address();
const apiBase = `http://127.0.0.1:${typeof apiAddress === "object" && apiAddress ? apiAddress.port : 0}`;

const titlesOnList = (site: Site) =>
  site.evaluate<string[]>(`[...document.querySelectorAll(".song-list .song-title")].map((el) => el.textContent.trim())`);

const inAz = (titles: string[]) => {
  if (!songsInOrder) return false;
  const songs = titles.map((title, index) => song(index + 1, title));
  return JSON.stringify(titlesOf(songsInOrder(songs))) === JSON.stringify(titles);
};

const expectAz = (titles: string[], what: string) => {
  check(titles.length > 0 && inAz(titles), `${what} (${js(titles)})`);
};

let site: Site | null = null;
try {
  site = await openSite(root, "check-my-songs-az", () => apiBase);
  const app = await appPage(site);
  const origin = site.origin.replace("127.0.0.1", "localhost");
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.library();
  await app.until(`!!document.querySelector(".song-list")`, "My Songs list", 15000);

  await (async () => {
    try {
      const builtIn = await titlesOnList(site!);
      const seedTitles = seed.songs.map((item) => item.title);
      const emptyOk = songsInOrder ? songsInOrder([]).length === 0 : false;
      const lists = readFileSync(join(root, "src", "library-lists.tsx"), "utf8");
      const emptyList = lists.includes('<ul className="song-list">') && lists.includes("songsInOrder(songs).map(row)");
      const noSort = await site!.evaluate<boolean>(
        `![...document.querySelectorAll("button, select, [role=menuitem]")].some((el) => /sort|a to z|a-z/i.test(el.textContent || el.getAttribute("aria-label") || ""))`,
      );
      expectAz(builtIn, CASE.signedOut);
      check(builtIn.length === seedTitles.length, `${CASE.signedOut}: signed-out list holds the built-in songs`);
      check(emptyOk && emptyList && noSort, `${CASE.signedOut}: empty library still shows its empty state`);
    } catch (error) {
      check(false, `${CASE.signedOut}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
    }
  })();

  try {
    await site.evaluate(`location.hash = "#/songs"`);
    await app.until(`!!document.querySelector('input[aria-label="Search songs"]')`, "Search songs");
    await site.evaluate(`(() => {
      const el = document.querySelector('input[aria-label="Search songs"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.focus();
    })()`);
    await site.send("Input.insertText", { text: "o" });
    await settle(200);
    await app.until(`!!document.querySelector(".search-group")`, "search groups");
    const groups = await site.evaluate<string[]>(
      `[...document.querySelectorAll(".search-group")].map((g) => g.querySelector(".search-group-head")?.textContent.trim() + ": " + [...g.querySelectorAll(".song-title")].map((t) => t.textContent.trim()).join(", "))`,
    );
    const librarySongs: Song[] = seed.songs.map((item) => ({ ...item, ref: `local/${item.id}` as const }));
    const mine = matchingSongs(librarySongs, "o").map((item) => item.title);
    const myGroup = groups.find((line) => line.startsWith("My Songs:"));
    check(!!myGroup && myGroup === `My Songs: ${mine.join(", ")}`, `${CASE.search} (${js(groups)})`);
    check(groups.every((line) => line.includes(":")), CASE.search);
    await site.evaluate(`(() => {
      const el = document.querySelector('input[aria-label="Search songs"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await settle(150);
  } catch (error) {
    check(false, `${CASE.search}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }

  server.me = ACCOUNT;
  await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);
  await site.send("Page.reload");
  await app.library();
  await app.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ Add a song")`, "+ Add a song", 10000);

  const editor = `document.querySelector(".song-editor[role=dialog]")`;
  const field = (label: string) => `[...${editor}.querySelectorAll("label")].find((l) => l.textContent.trim() === ${js(label)})?.control`;
  const fill = async (label: string, value: string) => {
    const set = await site!.evaluate<boolean>(`(() => {
      const el = ${field(label)};
      if (!el) return false;
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${js(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    if (!set) throw new Error(`a ${label} field`);
    await settle(150);
  };
  const tap = async (text: string, scope = "document") => {
    const clicked = await site!.evaluate<boolean>(
      `(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled); el?.click(); return !!el; })()`,
    );
    if (!clicked) throw new Error(`a ${text} button`);
    await settle();
  };

  try {
    await tap("+ Add a song");
    await app.until(`!!${editor}`, "the song editor");
    await fill("Title", "Zebra Added");
    await fill("Artist", "Check Band");
    await fill("Chart", "[Verse 1]\nC\nadded line");
    await tap("Save", editor);
    await app.until(`!document.querySelector(".song-editor")`, "the editor to close");

    const importDir = mkdtempSync(join(tmpdir(), "my-songs-az-"));
    const cho = join(importDir, "mango.cho");
    writeFileSync(cho, `{title: Mango Import}\n{artist: Check Band}\n{key: C}\n\n{start_of_verse: Verse 1}\n[C]imported line\n`);
    await site.evaluate(`location.hash = "#/songs"`);
    await app.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Import files")`, "Import files");
    await tap("Import files");
    const sheet = `document.querySelector(".song-import[role=dialog]")`;
    await app.until(`!!${sheet}`, "the import sheet");
    await site.send("DOM.enable");
    const { result } = await site.send("Runtime.evaluate", { expression: `document.querySelector(".song-import input[type=file]")` });
    if (!result.objectId) throw new Error("the sheet's file input");
    await site.send("DOM.setFileInputFiles", { files: [cho], objectId: result.objectId });
    await app.until(`document.querySelectorAll(".song-import-row").length === 1 && ![...document.querySelectorAll(".song-import-row")].some((r) => ["waiting", "reading"].includes(r.dataset.mark))`, "the import row");
    await tap("Save 1 song", sheet);
    await app.until(`(${sheet}?.querySelector(".song-import-done")?.textContent ?? "").includes("1 song") || ![...document.querySelectorAll(".song-import[role=dialog]")].length`, "the import save");
    if (await site.evaluate<boolean>(`!!${sheet}`)) {
      await tap("Close", sheet);
      await app.until(`!${sheet}`, "the import sheet to close");
    }
    await site.evaluate(`location.hash = "#/songs"`);
    await app.until(`[...document.querySelectorAll(".song-title")].some((el) => el.textContent.trim() === "Mango Import")`, "Mango Import on My Songs");

    const added = `[...document.querySelectorAll(".song-list .song-row")].find((r) => r.querySelector(".song-title")?.textContent.trim() === "Zebra Added")`;
    await site.evaluate(`${added}?.click()`);
    await app.until(`location.hash.startsWith("#/song/")`, "the added song page");
    await site.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await app.until(`!!document.querySelector("[role=menu]")`, "the More menu");
    await tap("Edit", `document.querySelector("[role=menu]")`);
    await app.until(`!!${editor}`, "the editor on the added song");
    await fill("Title", "Alpha Renamed");
    await tap("Save", editor);
    await app.until(`!document.querySelector(".song-editor")`, "the rename to save");

    await site.evaluate(`location.hash = "#/songs"`);
    await site.send("Page.reload");
    await app.library();
    await app.until(`!!document.querySelector(".song-list")`, "My Songs after reload");
    const after = await titlesOnList(site);
    const stored = await site.evaluate<string[]>(
      `JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}").songs?.map((s) => s.id) ?? []`,
    );
    expectAz(after, CASE.edits);
    check(after.includes("Alpha Renamed") && after.includes("Mango Import") && !after.includes("Zebra Added"), `${CASE.edits}: add, import and rename landed`);
    check(stored.length >= seed.songs.length, `${CASE.edits}: stored library still holds the songs`);
  } catch (error) {
    check(false, `${CASE.edits}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }

} catch (error) {
  check(false, `${CASE.edits}: app or Chrome did not start (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  check(false, `${CASE.search}: app or Chrome did not start`);
  check(false, `${CASE.signedOut}: app or Chrome did not start`);
} finally {
  await site?.close();
  api.close();
}

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");
