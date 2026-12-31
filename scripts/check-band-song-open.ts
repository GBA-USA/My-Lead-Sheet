import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { bandPageReady } from "./nav-band.ts";
import { passwordKey } from "../src/password.ts";

/**
 * check:band-song-open. A tap on a song in a band setlist opens it at its place in the set, in the setlist's key on
 * every phone, read from the server when the phone lacks it. A member's notation, tempo, text size and scroll speed
 * hold and stay that member's. Part 1 runs the pure rules in Node. Part 2 is a band of three (Olive made it, Mona and
 * Theo joined) on three browser profiles and one local Worker, with ACCOUNT_REQUIRED on unless a case says otherwise.
 * `SHOTS=<dir>` saves the open setlist and the open song at 390 and 1280 px in both themes.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n").slice(0, 8).join(" ") : String(error)}`);
  }
}

// ---------------------------------------------------------------- Part 1: Node

type Shared = { ref: string; semitones: number; from: "setlist" | "live" } | null;
type Rights = { keepsSettings: boolean; canEditChart: boolean };
const unitDir = mkdtempSync(join(tmpdir(), "check-band-song-open-unit-"));
/** Bundled inside a case, so a tree without the file fails that case by name. */
async function bundled<T>(name: string, contents: string): Promise<T> {
  const out = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const file = join(unitDir, `${name}.mjs`);
  writeFileSync(file, out.outputFiles[0].text);
  return (await import(pathToFileURL(file).href)) as T;
}

await check("rights-unit: who keeps settings and who may edit the chart, for each kind of song", async () => {
  const { songRights } = await bundled<{ songRights(song: object, owner: string | null | undefined, canEdit?: boolean): Rights }>("rights", `export { songRights } from "./src/song-version.ts";`);
  const own = { ref: "local/7" };
  const copy = { ref: "local/8", copy: { id: "c", canSendOn: true } };
  const band = { ref: "band_a/song_1" };
  const both = (value: boolean): Rights => ({ keepsSettings: value, canEditChart: value });
  assert.deepEqual(songRights(own, "me"), both(true), "an own song");
  assert.deepEqual(songRights(own, null), both(true), "an own song, signed out");
  assert.deepEqual(songRights(copy, "me"), both(false), "a friend's copy");
  assert.deepEqual(songRights(band, "me", true), both(true), "a band song for its owner");
  assert.deepEqual(songRights(band, "me", false), { keepsSettings: true, canEditChart: false }, "a band song for a member");
  assert.deepEqual(songRights(band, "me"), { keepsSettings: true, canEditChart: false }, "a band song cached before the server sent canEdit");
  for (const nobody of [null, undefined]) assert.deepEqual(songRights(band, nobody, true), both(false), `a band song with owner ${nobody}`);
});

await check("semitones-unit: the shared key, else the player's own, else the Transpose default", async () => {
  const { shownSemitones } = await bundled<{ shownSemitones(own: number | null, transposeDefault: number, shared: Shared): number }>("shared", `export { shownSemitones } from "./src/shared-key.ts";`);
  for (const own of [null, -3, 0, 5])
    for (const transpose of [0, 2]) {
      assert.equal(shownSemitones(own, transpose, null), own ?? transpose, `own ${own}, default ${transpose}`);
      for (const semitones of [-11, 0, 2])
        for (const from of ["setlist", "live"] as const) assert.equal(shownSemitones(own, transpose, { ref: "band_a/s", semitones, from }), semitones, `own ${own}, default ${transpose}, ${from} ${semitones}`);
    }
});

await check("seam-unit: a key reaches only the song it names, and null takes it back", async () => {
  const seam = await bundled<{ shareKey(key: Shared): void; sharedKeyFor(ref: string | null): Shared }>("seam", `export { shareKey, sharedKeyFor } from "./src/shared-key.ts";`);
  const key: Shared = { ref: "band_a/s", semitones: 2, from: "live" };
  assert.equal(seam.sharedKeyFor("band_a/s"), null);
  seam.shareKey(key);
  assert.deepEqual([seam.sharedKeyFor("band_a/s"), seam.sharedKeyFor("band_a/other"), seam.sharedKeyFor("local/1"), seam.sharedKeyFor(null)], [key, null, null, null]);
  seam.shareKey(null);
  assert.equal(seam.sharedKeyFor("band_a/s"), null);
});

const { displayKeyLabel } = await bundled<{ displayKeyLabel(song: object, semitones: number): string }>("music", `export { displayKeyLabel } from "./src/music.ts";`);
rmSync(unitDir, { recursive: true, force: true, maxRetries: 5 });

// ---------------------------------------------------------------- Part 2: a band of three on one Worker

const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: ({ id: number; title: string; keyLabel: string; tempo: number | null } & Record<string, unknown>)[] };
const songOf = (id: number) => seed.songs.find((item) => item.id === id)!;
const content = (id: number, title?: string) => {
  const { id: _id, ...song } = songOf(id);
  return title ? { ...song, title } : song;
};
/** The set, in order: three plain songs, and the third has the shared key. The fourth keeps Next alive on the third. */
const SET = [1, 2, 8, 4];
const [FIRST, , THIRD, FOURTH] = SET.map(songOf);
const UP = 2;
const keyOf = (id: number, semitones: number) => displayKeyLabel(songOf(id), semitones);

const LIB = "leadSheetsLibraryV2";
const LIBRARY = "/api/bands/library";
/** Counts a page's API calls, can hold one path with no answer, refuse it or answer as with `ACCOUNT_REQUIRED` off, and samples the key on every frame. */
const SPY = `(() => {
  const real = window.fetch.bind(window);
  window.__calls = []; window.__hang = sessionStorage.getItem("__hang"); window.__refuse = null;
  window.fetch = async (input, init) => {
    const path = new URL(typeof input === "string" ? input : (input.url ?? String(input)), location.href).pathname;
    window.__calls.push(path);
    if (window.__hang === path) return new Promise((_, stop) => init?.signal?.addEventListener("abort", () => stop(new DOMException("", "AbortError"))));
    const refuse = window.__refuse;
    if (refuse?.path === path) return new Response(JSON.stringify(refuse.body), { status: refuse.status, headers: { "content-type": "application/json" } });
    const reply = await real(input, init);
    if (!path.startsWith("/api/") || !sessionStorage.getItem("__walloff")) return reply;
    return new Response((await reply.text()).replace('"accountRequired":true', '"accountRequired":false'), { status: reply.status, headers: reply.headers });
  };
  window.__frames = [];
  const frame = () => {
    const strip = document.querySelector(".controls .key-name")?.textContent;
    const sheet = document.querySelector(".sheet .meta")?.textContent.match(/Key: (.*?) •/)?.[1];
    const seen = [document.querySelector(".sheet .sheet-name")?.textContent ?? null, strip ?? null, sheet ?? null];
    if (JSON.stringify(window.__frames.at(-1)) !== JSON.stringify(seen)) window.__frames.push(seen);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();`;

const stateDir = mkdtempSync(join(tmpdir(), "check-band-song-open-"));
let apiBase = "";
const NAME = "check-band-song-open";
const [ownerSite, memberSite, spareSite] = await Promise.all([openSite(root, NAME, () => apiBase), openSite(root, `${NAME}-2`, () => apiBase), openSite(root, `${NAME}-3`, () => apiBase)]);
/** Every phone opens the first site's address, the one origin the Worker takes. Each browser has its own profile. */
const origin = ownerSite.origin.replace("127.0.0.1", "localhost");
type Player = Awaited<ReturnType<typeof passwordPlayer>>;

async function phoneOf(on: Site) {
  const app = await appPage(on);
  await on.send("Page.addScriptToEvaluateOnNewDocument", { source: SPY });
  await on.send("Network.enable");
  await on.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const signIn = async (player: Player) => {
    const [name, ...value] = player.cookie.split("=");
    await on.send("Network.setCookie", { name, value: value.join("="), url: origin, httpOnly: true });
  };
  /** A phone that never ran the app: no cookie, no storage, no cached band. */
  const wipe = async () => {
    await on.send("Page.navigate", { url: "about:blank" });
    await on.send("Network.clearBrowserCookies");
    await on.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  };
  const open = async (hash: string) => {
    await on.send("Page.navigate", { url: "about:blank" });
    await on.send("Page.navigate", { url: `${origin}/${hash}` });
  };
  const start = async (player: Player) => {
    await signIn(player);
    await open("#/songs");
    await app.library();
    await app.until(`JSON.parse(localStorage.getItem("leadSheetsBackupV2") ?? "{}").account === ${js(player.userId)}`, `${player.name}'s backup on this phone`, 15000);
  };
  /** The phone knows whose it is. Until the server says so, a band song on a phone with no mark offers Sign in. */
  const named = (player: Player) => app.until(`localStorage.getItem("leadSheetsSignedIn") === ${js(player.userId)}`, `${player.name} named on this phone`, 15000);
  const go = async (hash: string, ready: string, what: string) => {
    await on.evaluate(`void (location.hash = ${js(hash)})`);
    await app.until(ready, what, 15000);
  };
  const leaveTo = async (hash: string) => {
    await on.evaluate(`void (location.hash = ${js(hash)})`);
    await settle(300);
  };
  const offline = (off: boolean) => on.send("Network.emulateNetworkConditions", { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const key = () => app.text(".controls .key-name");
  const title = () => app.text(".sheet .sheet-name");
  const shows = (name: string) => app.until(`document.querySelector(".sheet .sheet-name")?.textContent === ${js(name)}`, `${name} on the sheet`, 15000);
  const missing = (words: string, ms = 15000) => app.until(`(document.querySelector(".missing p")?.textContent ?? "").trim() === ${js(words)}`, `the words "${words}"`, ms);
  const hash = () => on.evaluate<string>("location.hash");
  /** A finger on the middle of `element`, through the browser's own touch input. */
  const touch = async (element: string) => {
    const at = await on.evaluate<{ x: number; y: number }>(`(() => { const el = ${element}; el.scrollIntoView({ block: "center" }); const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
    await on.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await on.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const tap = async (selector: string) => {
    assert.ok(await on.evaluate<boolean>(`(() => { const el = document.querySelector(${js(selector)}); el?.click(); return !!el; })()`), `${selector} to tap`);
    await settle();
  };
  const up = async (times: number) => {
    for (let i = 0; i < times; i += 1) await tap(`.controls [aria-label="Transpose up"]`);
  };
  /** The answer to "Save this as your version?", asked over the page the player went to. */
  const answer = async (word: "Save" | "Don't save") => {
    await app.until(`!!document.querySelector(".version-exit")`, "Save this as your version?");
    await app.click(word, `document.querySelector(".version-exit")`);
    await app.until(`!document.querySelector(".version-exit")`, "the question gone");
  };
  const mine = () => on.evaluate<{ songs: { id: number }[]; setlists: { id: number; name: string; band?: { state: string } }[] }>(`JSON.parse(localStorage.getItem(${js(LIB)}) ?? '{"songs":[],"setlists":[]}')`);
  const versions = (ref: string) => on.evaluate<string | null>(`localStorage.getItem(${js(`leadSheetsScrollVersions.${ref}`)})`);
  const signOut = async () => {
    await app.openMenu();
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "account"`, "the Account sheet");
    await app.click("Sign out", `document.querySelector(".account-sheet[data-step]")`);
    await app.until(`!localStorage.getItem("leadSheetsSignedIn")`, "signed out", 20000);
  };
  return { on, app, named, signIn, signOut, wipe, open, start, go, leaveTo, offline, key, title, shows, missing, hash, touch, tap, up, answer, mine, versions };
}
type PhonePage = Awaited<ReturnType<typeof phoneOf>>;

const pageErrors: string[] = [];
const api = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1", MY_SONGS_PER_ACCOUNT: "1" }, stateDir);
apiBase = api.base;

try {
  const [one, two, three] = [await phoneOf(ownerSite), await phoneOf(memberSite), await phoneOf(spareSite)];
  const [olive, mona, theo] = await Promise.all(
    [["Olive Reed", "olivereed"], ["Mona Lane", "monalane"], ["Theo Park", "theopark"]].map(([name, handle]) => passwordPlayer(apiBase, origin, name, handle)),
  );
  /** `who` signed in once more, as on another phone, so a sign-out there ends that session alone. */
  const again = async (who: Player): Promise<Player> => {
    const phone = new Phone(apiBase);
    const { salt } = (await phone.call("/api/auth/password/salt", { handle: who.handle }, { origin })).body as { salt: string };
    const reply = await phone.call("/api/auth/password/sign-in", { handle: who.handle, key: await passwordKey("violet tram 42 lantern", salt) }, { origin });
    assert.equal(reply.status, 200, `${who.name} signs in again (${js(reply.body)})`);
    return Object.assign(phone, { name: who.name, handle: who.handle, userId: who.userId });
  };
  const ok = async (who: Player, path: string, body: object) => {
    const reply = await who.call(path, body as never, { "X-Song-Shape": "chordpro" });
    assert.equal(reply.status, 200, `${path} answers 200 (${js(reply.body)})`);
    return reply.body as Record<string, any>;
  };
  const porch = (await ok(olive, "/api/bands/create", { name: "Porch Band" })).bandId as string;
  const closed = (await ok(olive, "/api/bands/create", { name: "Closed Band" })).bandId as string;
  for (const who of [mona, theo]) await ok(who, "/api/bands/join", { code: (await ok(olive, "/api/codes", { kind: "band", bandId: porch })).code });
  const share = async (bandId: string, id: number, title?: string) => (await ok(olive, `${LIBRARY}/share-song`, { bandId, song: content(id, title), choice: "private" })).songId as string;
  const shareSet = async (bandId: string, name: string, songIds: string[], keys?: Record<string, number>) =>
    (await ok(olive, `${LIBRARY}/share-setlist`, { bandId, name, songIds, tags: [], choice: "private", ...(keys ? { keys } : {}) })).setlistId as string;
  const ids: string[] = [];
  for (const id of SET) ids.push(await share(porch, id));
  const third = ids[2];
  const harbor = await shareSet(porch, "Harbor Set", ids, { [third]: UP });
  const goneSong = await share(porch, 6, "Going Song");
  const goneSet = await shareSet(porch, "Going Set", [ids[0]]);
  const closedSong = await share(closed, 9);

  const LIVE = (index: number, setlistId = harbor) => `#/live/band/${porch}/${setlistId}/${index}`;
  const SONG = (songId: string) => `#/band/${porch}/song/${songId}`;
  const ref = `${porch}/${third}`;
  const page = `document.querySelector(${js(`.band-page[data-band="${porch}"]`)})`;
  const VIEW = `${page}?.querySelector(".shared-setlist-open .band-setlist-view")`;
  const ROW = (index: number) => `${VIEW}?.querySelectorAll(".band-setlist-songs li")[${index}]?.querySelector("button")`;
  const openSet = async (phone: PhonePage) => {
    await phone.go(`#/band/${porch}`, `${bandPageReady(porch)} && !!${page}.querySelector(${js(`.band-setlist-row[data-name="Harbor Set"]`)})`, "Harbor Set in the band");
    await phone.on.evaluate(`${page}.querySelector(${js(`.band-setlist-row[data-name="Harbor Set"]`)}).click()`);
    await phone.app.until(`(${VIEW}?.querySelectorAll(".band-setlist-songs li").length ?? 0) === ${SET.length} && ${VIEW}.textContent.includes(${js(THIRD.title)})`, "Harbor Set open", 15000);
  };
  const tapRow = async (phone: PhonePage, index: number) => {
    assert.ok(await phone.on.evaluate<boolean>(`!!${ROW(index)}`), `row ${index + 1} is a button`);
    await phone.touch(ROW(index));
    await phone.shows(songOf(SET[index]).title);
  };

  await one.start(olive);
  await two.start(mona);
  await three.start(theo);

  await check("tap-opens: a tap on the third row opens the third song at its place in the set, with Prev and Next", async () => {
    await openSet(two);
    const box = await two.on.evaluate<{ height: number; width: number; row: number }>(`(() => { const b = ${ROW(2)}?.getBoundingClientRect(); const li = ${VIEW}.querySelectorAll(".band-setlist-songs li")[2].getBoundingClientRect(); return { height: b?.height ?? 0, width: b?.width ?? 0, row: li.width }; })()`);
    assert.ok(box.height >= 44 && box.width >= box.row - 1, `the whole row is the target (${js(box)})`);
    await tapRow(two, 2);
    assert.equal(await two.hash(), LIVE(2));
    const steps = await two.on.evaluate<(boolean | null)[]>(`["Previous song", "Next song"].map((name) => document.querySelector('.live-nav [aria-label="' + name + '"]')?.disabled ?? null)`);
    assert.deepEqual(steps, [false, false], "Prev and Next both work");
    await two.tap(`.live-nav [aria-label="Next song"]`);
    await two.shows(FOURTH.title);
    assert.equal(await two.hash(), LIVE(3));
  });

  await check("key-readout: in the set the key strip has no minus, no plus and no menu, and says Set in the setlist", async () => {
    await two.go(LIVE(2), `document.querySelector(".sheet .sheet-name")?.textContent === ${js(THIRD.title)}`, "the third song");
    const strip = await two.on.evaluate<{ buttons: number; menus: number; disabled: number; words: string }>(`(() => {
      const el = document.querySelector(".controls .transpose");
      return { buttons: el.querySelectorAll("button").length, menus: el.querySelectorAll("[aria-haspopup], [role=menu]").length, disabled: el.querySelectorAll(":disabled").length, words: el.innerText.replace(/\\s+/g, " ").trim() };
    })()`);
    assert.deepEqual([strip.buttons, strip.menus, strip.disabled], [0, 0, 0]);
    assert.ok(strip.words.includes("Set in the setlist") && strip.words.includes(keyOf(8, UP)), strip.words);
    const tools = await two.on.evaluate<string[]>(`["[aria-label='Chord view']", ".scroll-pill", "[aria-label='Scroll settings']", ".metronome-pill"].filter((s) => !document.querySelector(".controls " + s))`);
    assert.deepEqual(tools, [], "the other tools are there");
  });

  await check("setlist-key-shown: the creator and two members see the setlist's key, and a member's own +5 stays outside it", async () => {
    await two.go(SONG(third), `!!document.querySelector(".controls [aria-label='Transpose up']")`, "the band song outside a setlist");
    await two.up(5);
    assert.equal(await two.key(), keyOf(8, 5));
    await two.leaveTo(`#/band/${porch}`);
    await two.answer("Save");
    for (const phone of [one, two, three]) {
      await openSet(phone);
      await tapRow(phone, 2);
      await phone.app.until(`!!document.querySelector(".controls .key-name")`, "the key strip");
      assert.equal(await phone.key(), keyOf(8, UP), `the key on phone ${[one, two, three].indexOf(phone) + 1}`);
      assert.ok((await phone.app.text(".sheet .meta")).includes(`Key: ${keyOf(8, UP)} `), "the sheet is in the same key");
      await phone.tap(`.live-nav [aria-label="Previous song"]`);
      await phone.shows(songOf(SET[1]).title);
      assert.equal(await phone.key(), keyOf(2, 0), "a song with no shared key is as written");
    }
    await two.go(SONG(third), `!!document.querySelector(".controls [aria-label='Transpose up']")`, "the band song outside a setlist");
    assert.equal(await two.key(), keyOf(8, 5), "outside the set Mona's own key is back");
  });

  await check("transpose-default: Settings' Transpose default does not move a song inside a band setlist", async () => {
    const own = `leadSheetsPersonal`;
    const before = await three.on.evaluate<string | null>(`localStorage.getItem(${js(own)})`);
    const entry = { ...(JSON.parse(before ?? "{}")[theo.userId] ?? {}), transpose: 3 };
    await three.on.evaluate(`localStorage.setItem(${js(own)}, ${js(js({ ...JSON.parse(before ?? "{}"), [theo.userId]: entry }))})`);
    await three.open(SONG(third));
    await three.shows(THIRD.title);
    assert.equal(await three.key(), keyOf(8, 3), "the default applies outside a setlist");
    await three.leaveTo(LIVE(2));
    await three.app.until(`document.querySelector(".controls .key-readout")?.innerText.includes("Set in the setlist")`, "the readout");
    assert.equal(await three.key(), keyOf(8, UP));
    await three.leaveTo(LIVE(0));
    await three.shows(FIRST.title);
    assert.equal(await three.key(), keyOf(1, 0));
    await three.on.evaluate(before === null ? `localStorage.removeItem(${js(own)})` : `localStorage.setItem(${js(own)}, ${js(before)})`);
  });

  await check("no-flash: on every frame while the song opens, from a tap, an address and an outside visit, the key is the setlist's", async () => {
    await two.on.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    try {
      const watch = async (what: string, open: () => Promise<unknown>) => {
        await open();
        await two.app.until(`document.querySelector(".sheet .sheet-name")?.textContent === ${js(THIRD.title)} && location.hash === ${js(LIVE(2))}`, `the third song by ${what}`, 20000);
        await settle(700);
        const frames = (await two.on.evaluate<(string | null)[][]>("window.__frames")).filter((frame) => frame[0] === THIRD.title || frame[1] !== null);
        assert.ok(frames.length > 0, `${what}: frames were sampled`);
        for (const [name, strip, sheet] of frames) assert.deepEqual([name, strip, sheet], [THIRD.title, keyOf(8, UP), keyOf(8, UP)], `${what}: a frame shows another key (${js(frames)})`);
      };
      const reset = `void (window.__frames = [])`;
      await openSet(two);
      await two.on.evaluate(reset);
      await watch("a tap", () => two.touch(ROW(2)));
      await watch("its address", () => two.open(LIVE(2)));
      await two.go(SONG(third), `!!document.querySelector(".controls [aria-label='Transpose up']")`, "the song outside, in Mona's +5");
      // From the same song in another key: the change of address and the first look share one step, so no frame of the old page is judged.
      await watch("the same song outside", () => two.on.evaluate(`new Promise((done) => { addEventListener("hashchange", () => setTimeout(() => { window.__frames = []; done(0); }), { once: true }); location.hash = ${js(LIVE(2))}; })`));
    } finally {
      await two.on.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    }
  });

  const metaOf = async (phone: PhonePage) => ({
    notation: await phone.on.evaluate<string>(`document.querySelector("[aria-label='Chord view'] [aria-checked=true]")?.textContent.trim() ?? ""`),
    bpm: await phone.app.text(".controls .metronome-bpm"),
    size: await phone.on.evaluate<string>(`document.querySelector(".sheet")?.style.fontSize ?? ""`),
  });
  const scrollPercent = async (phone: PhonePage) => {
    await phone.tap(`.controls [aria-label="Scroll settings"]`);
    const percent = await phone.app.text(".bottom-sheet .percent");
    await phone.tap(`.bottom-sheet [aria-label="Close"]`);
    return percent;
  };
  const MONAS = { notation: "Nashville", bpm: "96 bpm" };
  let size = "";
  const holds = async (phone: PhonePage, what: string, withSize = true) => {
    const now = await metaOf(phone);
    assert.deepEqual({ notation: now.notation, bpm: now.bpm }, MONAS, what);
    if (withSize) assert.equal(now.size, size, `${what}: text size`);
    assert.equal(await scrollPercent(phone), "110%", `${what}: scroll speed`);
  };
  const asWritten = async (phone: PhonePage, who: string) => {
    const now = await metaOf(phone);
    assert.deepEqual([now.notation, now.bpm], ["Chords", `${THIRD.tempo} bpm`], `${who} sees the song as written`);
    assert.equal(await scrollPercent(phone), "100%", `${who}'s scroll speed`);
    assert.notEqual(now.size, size, `${who}'s text size`);
  };

  await check("member-keeps: numbers, tempo 96, text size and scroll speed set in the set hold after Save and a reload, on that phone alone", async () => {
    await two.leaveTo(LIVE(2));
    await two.shows(THIRD.title);
    const was = await metaOf(two);
    await two.app.click("Nashville", `document.querySelector(".controls")`);
    await two.tap(".controls .metronome-bpm");
    await two.on.evaluate(`(() => { const el = document.querySelector('.metronome-sheet input[aria-label="Metronome speed in bpm"]'); el.focus(); el.select(); })()`);
    await two.on.send("Input.insertText", { text: "96" });
    await two.on.evaluate(`document.activeElement.blur()`);
    await two.tap(`.metronome-sheet [aria-label="Close"]`);
    await two.tap(`.text-size [aria-label="Larger text"]`);
    await two.tap(`.controls [aria-label="Scroll settings"]`);
    for (let i = 0; i < 4 && (await two.app.text(".bottom-sheet .percent")) !== "110%"; i += 1) await two.tap(`.bottom-sheet [aria-label="Scroll faster"]`);
    await two.tap(`.bottom-sheet [aria-label="Close"]`);
    size = (await metaOf(two)).size;
    assert.notEqual(size, was.size, "the text grew");
    await holds(two, "as set");
    await two.leaveTo(`#/band/${porch}`);
    await two.answer("Save");
    await two.open(LIVE(2));
    await two.shows(THIRD.title);
    await two.app.until(`document.querySelector(".controls .metronome-bpm")?.textContent.trim() === "96 bpm"`, "tempo 96 after a reload");
    await holds(two, "after a reload");
    assert.equal(await two.key(), keyOf(8, UP), "in the setlist's key");
    for (const [phone, who] of [[one, "Olive"], [three, "Theo"]] as const) {
      await phone.open(LIVE(2));
      await phone.shows(THIRD.title);
      await asWritten(phone, who);
    }
    // Outside a setlist, on the band's Songs list, the member's own key holds beside them.
    await two.go(`#/band/${porch}?s=songs`, `[...document.querySelectorAll(".band-library-songs button")].some((b) => b.textContent.includes(${js(THIRD.title)}))`, "the band's Songs list");
    await two.on.evaluate(`[...document.querySelectorAll(".band-library-songs button")].find((b) => b.textContent.includes(${js(THIRD.title)})).click()`);
    await two.app.until(`location.hash === ${js(SONG(third))} && !!document.querySelector(".controls [aria-label='Transpose down']")`, "the song from the Songs list");
    assert.equal(await two.key(), keyOf(8, 5), "saving in the set left Mona's own key as it was");
    for (let i = 0; i < 3; i += 1) await two.tap(`.controls [aria-label="Transpose down"]`);
    await two.leaveTo("#/bands");
    await two.answer("Save");
    await two.open(SONG(third));
    await two.shows(THIRD.title);
    assert.equal(await two.key(), keyOf(8, 2), "+2 holds outside the set");
    await holds(two, "outside the set");
    await one.open(SONG(third));
    await one.shows(THIRD.title);
    assert.equal(await one.key(), keyOf(8, 0), "Olive still sees the song as written");
    await asWritten(one, "Olive");
  });

  await check("gig-as-planned: on the gig stage the song is as the band planned it, in none of the member's own settings", async () => {
    const day = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    const gigId = (await ok(olive, "/api/bands/gig/plan", { bandId: porch, setlistId: harbor, name: "Friday", date: day })).gig.gigId as string;
    await two.go(`#/band/${porch}?s=gigs`, `[...(document.querySelector(${js(`.band-page [data-gig="${gigId}"]`)})?.querySelectorAll(".gig-card-lineup li") ?? [])].some((li) => li.textContent.includes("Mona Lane") && li.textContent.includes("Downloaded ✓"))`, "the gig on Mona's phone");
    await two.leaveTo(`#/gig/${porch}/${gigId}/2`);
    await two.shows(THIRD.title);
    await settle(300);
    const gig = await two.on.evaluate<{ meta: string; chords: string[]; title: string }>(`({ meta: document.querySelector(".sheet .meta").textContent, chords: [...document.querySelectorAll(".sheet .chords")].flatMap((el) => el.textContent.trim().split(/\\s+/)).filter(Boolean), title: document.querySelector(".shell-header").textContent })`);
    assert.ok(gig.meta.includes(`Key: ${keyOf(8, 0)} `), `the key as written (${gig.meta})`);
    assert.ok(gig.title.includes(String(THIRD.tempo)), `the band's tempo (${gig.title})`);
    assert.ok(gig.chords.length > 0 && gig.chords.every((chord) => /^[A-G(N]/.test(chord)), `chords, not numbers (${js(gig.chords.slice(0, 6))})`);
    await two.leaveTo(SONG(third));
    await two.shows(THIRD.title);
    assert.equal(await two.key(), keyOf(8, 2), "outside the gig her own key is still hers");
  });

  await check("song-timing: a member's own length and tempo from More stay on that member's phone", async () => {
    await two.open(SONG(ids[0]));
    await two.shows(FIRST.title);
    await two.tap(`.shell-header [aria-label="More"]`);
    await two.app.click("Song timing", `document.querySelector(".shell-header [role=menu]")`);
    await two.app.until(`!!document.querySelector(".song-data input")`, "the Song timing sheet", 15000);
    const bpm = `[...document.querySelectorAll(".song-data input")].find((el) => (el.labels?.[0]?.textContent ?? el.getAttribute("aria-label") ?? "").match(/tempo|bpm/i))`;
    assert.equal(await two.on.evaluate<string>(`${bpm}.value`), String(FIRST.tempo), "it opens on the band's tempo");
    await two.on.evaluate(`(() => { const el = ${bpm}; el.focus(); el.select(); })()`);
    await two.on.send("Input.insertText", { text: "121" });
    await two.app.click("Save", `document.querySelector(".song-data")`);
    await two.app.until(`document.querySelector(".sheet .meta")?.textContent.includes("121")`, "the new tempo on the sheet");
    await two.open(SONG(ids[0]));
    await two.shows(FIRST.title);
    assert.ok((await two.app.text(".sheet .meta")).includes("121"), "it holds after a reload");
    await one.open(SONG(ids[0]));
    await one.shows(FIRST.title);
    assert.ok((await one.app.text(".sheet .meta")).includes(String(FIRST.tempo)), "Olive's phone has the band's tempo");
  });

  await check("member-read-only: no Edit in More for a member, Edit for the sharer, no Delete or Send for either, and a double tap on a lyric opens no editor", async () => {
    for (const [phone, who, may] of [[two, "a member", ["Song timing"]], [one, "the owner", ["Song timing", "Edit"]]] as const) {
      await phone.open(LIVE(2));
      await phone.shows(THIRD.title);
      await phone.tap(`.shell-header [aria-label="More"]`);
      const items = await phone.on.evaluate<string[]>(`[...document.querySelectorAll(".shell-header [role=menu] [role=menuitem]")].filter((el) => !el.disabled).map((el) => el.textContent.trim())`);
      assert.deepEqual(items, may, `what ${who} may tap in More`);
      await phone.on.evaluate(`document.body.click()`);
      await phone.on.evaluate(`document.querySelector(".sheet .lyrics").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }))`);
      await settle(400);
      assert.equal(await phone.on.evaluate<number>(`document.querySelectorAll(".sheet input, .sheet textarea, .chart.is-editable, .song-editor").length`), 0, `no editor for ${who}`);
    }
  });

  await check("never-in-my-songs: My Songs is as it was, and Mona's own room holds no line of the band's chart", async () => {
    const lyric = (js(songOf(8).body).match(/"lyrics":"([^"]{12,})"/)?.[1] ?? "").trim();
    assert.ok(lyric.length >= 12, "a lyric line to look for");
    await two.on.evaluate(`void document.dispatchEvent(new Event("visibilitychange"))`);
    const rows = async () => (await ok(mona, "/api/backup", { since: 0, changes: [] })).rows as { key: string; value: string | null }[];
    const kept = `leadSheetsScrollVersions.${ref}`;
    const songRows = async () => (await rows()).filter((row) => /^leadSheetsSong\./.test(row.key) && row.value !== null);
    const arrived = async () => (await rows()).some((row) => row.key === kept && row.value?.includes('"metronomeBpm":96')) && (await songRows()).length >= seed.songs.length;
    for (const end = Date.now() + 10000; !(await arrived()); await settle(300)) assert.ok(Date.now() < end, "Mona's settings and her own 15 songs reach her own room");
    // Mona's phone is an existing player's, so her own 15 are backed up, song 8 among them. The band's chart started as Olive's song 8 and
    // reads the same, so a copy of it shows as one more row: a second one with its words, or a song id that is not one of the 15.
    assert.deepEqual((await rows()).filter((row) => row.value?.includes(lyric)).map((row) => row.key), ["leadSheetsSong.8"], "only her own song 8 holds the words");
    assert.deepEqual((await songRows()).map((row) => row.key).sort(), seed.songs.map((song) => `leadSheetsSong.${song.id}`).sort(), "her room holds her own 15 songs and no other");
    assert.equal((await two.mine()).songs.length, seed.songs.length, "My Songs has the songs it started with");
    const olives = (await ok(olive, "/api/backup", { since: 0, changes: [] })).rows as { key: string }[];
    assert.deepEqual(olives.filter((row) => row.key.includes(porch)).map((row) => row.key), [], "nothing of Mona's is in Olive's room");
  });

  await check("server-read: a phone that never opened the band shows the song and the set from their addresses", async () => {
    for (const [hash, want] of [[SONG(third), 0], [LIVE(2), UP]] as const) {
      await three.wipe();
      await three.signIn(theo);
      await three.open(hash);
      await three.shows(THIRD.title);
      await three.app.until(`!!document.querySelector(".controls .key-name")`, "the key strip");
      assert.equal(await three.key(), keyOf(8, want), hash);
      assert.ok((await three.on.evaluate<string[]>("window.__calls")).includes(LIBRARY), "the server was asked");
      const frames = (await three.on.evaluate<(string | null)[][]>("window.__frames")).filter((frame) => frame[0] !== null);
      for (const frame of frames) assert.equal(frame[1], keyOf(8, want), `no frame shows another key (${js(frames)})`);
    }
    await three.app.until(`new Promise((done) => { const open = indexedDB.open("mls-phone"); open.onsuccess = () => { const db = open.result; const there = db.objectStoreNames.contains("sharedSetlists"); if (!there) { db.close(); return done(false); } const get = db.transaction("sharedSetlists").objectStore("sharedSetlists").get(${js(`${porch}/${harbor}`)}); get.onsuccess = () => { db.close(); done(get.result?.bandName === "Porch Band"); }; }; open.onerror = () => done(false); })`, "the band kept on the phone, by name", 10000);
    const row = await three.on.evaluate<Record<string, unknown>>(`new Promise((done) => { const open = indexedDB.open("mls-phone"); open.onsuccess = () => { const get = open.result.transaction("bandSongs").objectStore("bandSongs").get(${js(ref)}); get.onsuccess = () => { open.result.close(); done(get.result); }; }; })`);
    assert.deepEqual([row.sharedBy, typeof row.rev, row.canEdit, row.bandName], [olive.userId, "number", false, "Porch Band"], "the server's row is cached whole");
  });

  await check("offline-cached: with no signal the set opens from the phone, in its key, and Next and Prev work", async () => {
    await three.offline(true);
    try {
      await three.leaveTo("#/bands");
      await three.leaveTo(LIVE(2));
      await three.shows(THIRD.title);
      assert.equal(await three.key(), keyOf(8, UP));
      await three.tap(`.live-nav [aria-label="Next song"]`);
      await three.shows(FOURTH.title);
      await three.tap(`.live-nav [aria-label="Previous song"]`);
      await three.shows(THIRD.title);
    } finally {
      await three.offline(false);
    }
  });

  const buttons = (phone: PhonePage) => phone.on.evaluate<string[]>(`[...document.querySelectorAll(".missing :is(a, button)")].map((el) => el.textContent.trim())`);
  await check("states: not on the phone with no signal, then the song by itself once the signal is back", async () => {
    await three.wipe();
    await three.signIn(theo);
    await three.open("#/songs");
    await three.app.library();
    await three.named(theo);
    await three.offline(true);
    try {
      for (const hash of [SONG(third), LIVE(2)]) {
        await three.leaveTo(hash);
        await three.missing("That song isn't on this phone.");
        assert.deepEqual(await buttons(three), ["Try again", "Back to the band"]);
      }
    } finally {
      await three.offline(false);
    }
    await three.shows(THIRD.title);
  });

  await check("states: a phone that cannot name its account yet says Opening, or with no signal that the song is not here, then shows the song", async () => {
    // Held before Songs loads: an answer still on its way there would name the phone again after the mark is cleared.
    await three.on.evaluate(`sessionStorage.setItem("__hang", "/api/me")`);
    await three.open("#/songs");
    await three.app.library();
    await three.on.evaluate(`localStorage.setItem("leadSheetsSignedIn", "1")`);
    await three.open(SONG(third));
    await three.missing("Opening…");
    await three.offline(true);
    try {
      await three.missing("That song isn't on this phone.");
    } finally {
      await three.offline(false);
    }
    await three.on.evaluate(`sessionStorage.removeItem("__hang")`);
    await three.open(SONG(third));
    await three.shows(THIRD.title);
  });

  await check("states: Opening while the server is out, and a reply that never comes ends in Try again", async () => {
    await three.wipe();
    await three.signIn(theo);
    await three.open("#/songs");
    await three.app.library();
    await three.named(theo);
    await three.on.evaluate(`void (window.__hang = ${js(LIBRARY)})`);
    await three.leaveTo(LIVE(2));
    await three.missing("Opening…");
    await three.missing("That song isn't on this phone.", 25000);
    await three.on.evaluate(`void (window.__hang = null)`);
    await three.app.click("Try again", `document.querySelector(".missing")`);
    await three.shows(THIRD.title);
  });

  await check("states: a song or a setlist that left the band says so, by the band's name, from a phone that still has it", async () => {
    await two.open(SONG(goneSong));
    await two.shows("Going Song");
    await two.leaveTo(LIVE(0, goneSet));
    await two.shows(FIRST.title);
    await two.leaveTo("#/bands");
    await ok(olive, `${LIBRARY}/unshare-song`, { bandId: porch, songId: goneSong });
    await ok(olive, `${LIBRARY}/unshare-setlist`, { bandId: porch, setlistId: goneSet });
    await two.leaveTo(SONG(goneSong));
    await two.missing("That song isn't in Porch Band any more.");
    assert.deepEqual(await buttons(two), ["Back to the band"]);
    await two.leaveTo(LIVE(0, goneSet));
    await two.missing("That setlist isn't in the band any more.");
    assert.deepEqual(await buttons(two), ["Back to the band"]);
    await two.on.evaluate(`document.querySelector(".missing a").click()`);
    await two.app.until(bandPageReady(porch), "the band page", 15000);
  });

  await check("states: an empty setlist says so", async () => {
    const empty = await shareSet(porch, "Empty Set", []);
    await two.leaveTo(LIVE(0, empty));
    await two.missing("This setlist is empty.");
    await ok(olive, `${LIBRARY}/unshare-setlist`, { bandId: porch, setlistId: empty });
  });

  await check("states: a band the player is not in, an unknown band and a malformed id say so and show no song", async () => {
    for (const [hash, words] of [
      [`#/band/${closed}/song/${closedSong}`, "You're not in this band any more."],
      [`#/live/band/${closed}/setlist_x/0`, "You're not in this band any more."],
      [`#/band/not-a-band/song/x`, "This band isn't there any more."],
    ]) {
      await two.leaveTo(hash);
      await two.missing(words);
      assert.deepEqual(await buttons(two), ["Back to Bands"], hash);
      assert.equal(await two.on.evaluate<number>(`document.querySelectorAll(".sheet").length`), 0);
    }
  });

  await check("states: signed out with ACCOUNT_REQUIRED on, the wall stands over the address and the song opens after sign-in", async () => {
    await three.wipe();
    await three.open(LIVE(2));
    await three.app.until(`!!document.querySelector(".account-sheet[data-step]")`, "the sign-in wall", 15000);
    assert.deepEqual(await three.on.evaluate(`[document.querySelectorAll(".account-sheet .account-close").length, document.querySelectorAll(".shell-header, .missing, .sheet").length]`), [0, 0], "no way past it and nothing of the band behind it");
    await three.signIn(theo);
    await three.on.send("Page.reload");
    await three.shows(THIRD.title);
    assert.equal(await three.hash(), LIVE(2), "the same address");
  });

  await check("states: signed out with ACCOUNT_REQUIRED off, the page offers Sign in, and the sheet can be closed", async () => {
    await three.wipe();
    await three.open("#/songs");
    // The Worker's own answers with the setting off: each says no account is needed.
    await three.on.evaluate(`sessionStorage.setItem("__walloff", "1")`);
    for (const hash of [SONG(third), LIVE(2)]) {
      await three.open(hash);
      await three.missing("Sign in to open this song.");
      assert.deepEqual(await buttons(three), ["Sign in", "Back to the band"]);
    }
    await three.app.click("Sign in", `document.querySelector(".missing")`);
    await three.app.until(`!!document.querySelector(".account-sheet[data-step] .account-close")`, "a sign-in sheet that closes");
    await three.tap(".account-sheet[data-step] .account-close");
    await three.missing("Sign in to open this song.");
    await three.on.evaluate(`sessionStorage.removeItem("__walloff")`);
  });

  await check("states: a session that ended keeps the cached song up and shows nothing else of the band", async () => {
    await three.wipe();
    await three.start(theo);
    await three.leaveTo(LIVE(2));
    await three.shows(THIRD.title);
    await three.app.until(`window.__calls.includes(${js(LIBRARY)})`, "the first read");
    await settle(500);
    await three.on.evaluate(`void (window.__refuse = ${js({ path: LIBRARY, status: 401, body: { error: "signed-out" } })})`);
    await three.leaveTo("#/songs");
    await three.leaveTo(LIVE(2));
    await settle(800);
    assert.equal(await three.title(), THIRD.title, "the song stays for the gig");
    assert.equal(await three.key(), keyOf(8, UP));
    await three.leaveTo(SONG("song_nobody_has"));
    await three.missing("Sign in to open this song.");
  });

  await check("mine-linked-plays: Live on a linked entry in Mine plays the band's chart in the setlist's key", async () => {
    await one.open("#/songs");
    await one.app.library();
    await one.on.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem(${js(LIB)}));
      lib.setlists.push({ id: 901, name: "Harbor Set", songIds: [], refs: ${js(ids.map((id) => `${porch}/${id}`))}, band: { bandId: ${js(porch)}, setlistId: ${js(harbor)}, state: "linked" } });
      localStorage.setItem(${js(LIB)}, JSON.stringify(lib));
    })()`);
    await one.open("#/setlists");
    await one.app.until(`!!document.querySelector('.setlists-mine a.live-launch[href="#/live/901/0"]')`, "the linked entry in Mine", 15000);
    await one.on.evaluate(`void (window.__frames = [])`);
    await one.on.evaluate(`document.querySelector('.setlists-mine a.live-launch[href="#/live/901/0"]').click()`);
    await one.shows(FIRST.title);
    for (const index of [1, 2]) {
      await one.tap(`.live-nav [aria-label="Next song"]`);
      await one.shows(songOf(SET[index]).title);
    }
    assert.equal(await one.hash(), "#/live/901/2", "in solo Live, from Mine");
    assert.equal(await one.key(), keyOf(8, UP));
    assert.equal(await one.on.evaluate<number>(`document.querySelectorAll(".controls .transpose button").length`), 0, "a readout");
    const wrong = (await one.on.evaluate<(string | null)[][]>("window.__frames")).filter((frame) => frame[0] === THIRD.title && frame[1] !== keyOf(8, UP));
    assert.deepEqual(wrong, [], "no frame shows another key");
    assert.equal((await one.mine()).setlists.find((item) => item.id === 901)?.band?.state, "linked");
    // The band's order, not the one Mine last heard: the row is what plays.
    await ok(olive, `${LIBRARY}/edit-setlist`, { bandId: porch, setlistId: harbor, base: ((await ok(olive, LIBRARY, { bandId: porch })).setlists as { setlistId: string; rev: number }[]).find((item) => item.setlistId === harbor)!.rev, name: "Harbor Set", songIds: [ids[2], ids[0], ids[1], ids[3]], tags: [], keys: { [third]: UP } });
    await one.open("#/live/901/0");
    await one.shows(THIRD.title);
    assert.equal(await one.key(), keyOf(8, UP));
  });

  await check("mine-linked-gone: with the row out of the band, Live from Mine says so and leads back to Setlists", async () => {
    await one.on.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem(${js(LIB)}));
      lib.setlists.push({ id: 902, name: "Going Set", songIds: [], refs: [${js(`${porch}/${ids[0]}`)}], band: { bandId: ${js(porch)}, setlistId: ${js(goneSet)}, state: "linked" } });
      localStorage.setItem(${js(LIB)}, JSON.stringify(lib));
    })()`);
    await one.open("#/live/902/0");
    await one.missing("That setlist isn't in the band any more.");
    assert.deepEqual(await buttons(one), ["Back to Setlists"]);
  });

  await check("leaves-clean: after the set, an own song shows its own key and its steppers", async () => {
    await one.open("#/live/901/0");
    await one.shows(THIRD.title);
    await one.leaveTo("#/song/8");
    await one.shows(THIRD.title);
    assert.equal(await one.key(), keyOf(8, 0));
    await one.up(1);
    assert.equal(await one.key(), keyOf(8, 1), "the steppers work");
    await one.leaveTo("#/songs");
    await one.answer("Don't save");
  });

  await check("second-phone: Mona's settings are on her second phone after one sync", async () => {
    await three.wipe();
    await three.start(await again(mona));
    await three.app.until(`localStorage.getItem(${js(`leadSheetsScrollVersions.${ref}`)}) !== null`, "her settings on the new phone", 15000);
    await three.leaveTo(SONG(third));
    await three.shows(THIRD.title);
    assert.equal(await three.key(), keyOf(8, 2), "her own +2");
    await holds(three, "on the second phone", false);
  });

  await check("account-switch: Theo on Mona's phone sees none of her settings, and they are back when she signs in again", async () => {
    pageErrors.push(...(await three.app.errors()));
    const hers = await three.versions(ref);
    await three.leaveTo("#/songs");
    await three.signOut();
    await three.start(await again(theo));
    await three.leaveTo(SONG(third));
    await three.shows(THIRD.title);
    await three.app.until(`!!document.querySelector(".controls .key-name")`, "the key strip");
    assert.equal(await three.key(), keyOf(8, 0));
    assert.deepEqual([(await metaOf(three)).notation, (await metaOf(three)).bpm], ["Chords", `${THIRD.tempo} bpm`]);
    await three.up(1);
    await three.leaveTo("#/songs");
    await three.answer("Save");
    assert.ok(!(await three.versions(ref))!.includes('"metronomeBpm":96'), "Theo's saved version holds nothing of Mona's");
    await three.signOut();
    await three.start(await again(mona));
    await three.app.until(`localStorage.getItem(${js(`leadSheetsScrollVersions.${ref}`)}) === ${js(hers)}`, "Mona's own settings back, unchanged", 15000);
  });

  await check("widths: the open setlist and the song fit 360 to 1280 px in both themes, 44 px tap boxes", async () => {
    const bad: string[] = [];
    const measure = async (label: string, area: string) => {
      for (const width of [360, 390, 768, 884, 1024, 1280]) {
        await two.on.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 1024 });
        for (const theme of ["day", "stage"]) {
          await two.on.evaluate(`document.documentElement.dataset.theme = ${js(theme)}; new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
          bad.push(
            ...(await two.on.evaluate<string[]>(`(() => {
              const out = document.documentElement.scrollWidth > innerWidth + 1 ? ["scrolls sideways"] : [];
              for (const el of document.querySelectorAll(${js(area)})) {
                const box = el.getBoundingClientRect();
                if (!box.width) { out.push("hidden: " + el.className); continue; }
                if (el.tagName === "BUTTON" && (box.height < 43.5 || box.width < 43.5)) out.push("small: " + el.textContent.trim().slice(0, 24) + " " + Math.round(box.width) + "x" + Math.round(box.height));
                if (box.right > innerWidth + 1 || box.left < 0 || el.scrollWidth > el.clientWidth + 1) out.push("cut or off screen: " + el.textContent.trim().slice(0, 24));
              }
              return out;
            })()`)).map((what) => `${label} @${width} ${theme}: ${what}`),
          );
          if (shots && (width === 390 || width === 1280)) await two.app.shot(join(shots, `${label}-${width}-${theme}.png`));
        }
      }
      await two.on.evaluate(`void delete document.documentElement.dataset.theme`);
      await two.on.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    };
    await openSet(two);
    await measure("setlist", ".band-setlist-songs li > button");
    await two.leaveTo(LIVE(0));
    await two.shows(THIRD.title);
    await measure("song", ".controls .key-readout, .controls .key-shared-from, .controls .metronome-pill, .controls .scroll-caret");
    assert.deepEqual(bad, [], bad.slice(0, 6).join("; "));
  });

  await check("no page errors", async () => assert.deepEqual([...pageErrors, ...(await one.app.errors()), ...(await two.app.errors()), ...(await three.app.errors())], []));
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await Promise.all([ownerSite.close(), memberSite.close(), spareSite.close()]);
  await api.worker.dispose().catch(() => {});
  rmSync(stateDir, { recursive: true, force: true, maxRetries: 5 });
}

if (failed > 0) {
  console.log(`check:band-song-open: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-song-open passed");
process.exit(0);
