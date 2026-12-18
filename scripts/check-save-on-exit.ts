/**
 * Save on exit: the Revert/Save bar is gone, a change shows at once, and leaving a changed song asks
 * "Save this as your version?" over the page it went to, with Save and Don't save. A tap outside or Escape keeps the
 * change for later. Live Prev and Next never ask, a pick of another version asks first, locked songs never ask.
 * X1 to X20 are the behavior; G1 to G3 are guards that hold before and after; G4 keeps the bar's styles gone.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { passwordKey } from "../src/password.ts";
import { Phone, startApi } from "./api-session.ts";
import { PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { openMetronomeSheet } from "./metronome-page.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
execFileSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "-p", "worker"], { cwd: root, stdio: "inherit" });

const js = (value: unknown) => JSON.stringify(value);
const settle = (ms = 250) => new Promise((done) => setTimeout(done, ms));

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
  },
});
type Model = typeof import("../src/song-version.ts") & typeof import("../src/storage.ts");
const built = await bundle({
  stdin: { contents: 'export * from "./src/song-version.ts"; export * from "./src/storage.ts";', resolveDir: root, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
});
const model = (await import(`data:text/javascript,${encodeURIComponent(built.outputFiles[0].text)}`)) as Model;

class Failed extends Error {}
let failures = 0;
let problems: string[] = [];
const expect = (ok: boolean, detail: string) => {
  if (!ok) problems.push(detail);
  return ok;
};
async function test(name: string, run: () => Promise<void>) {
  problems = [];
  try {
    await run();
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }
  if (problems.length) failures += 1;
  console.log(problems.length ? `FAIL ${name}: ${problems[0].split("\n")[0]}` : `ok   ${name}`);
}

/** Made-up songs for this check only. */
const chart = (title: string, key: string, tempo: number, lines: string[]) =>
  [
    `{title: ${title}}`,
    "{artist: The Porch Lights}",
    `{key: ${key}}`,
    `{tempo: ${tempo}}`,
    "{time: 4/4}",
    "{duration: 3:05}",
    '{start_of_verse: label="Verse 1"}',
    ...lines,
    "{end_of_verse}",
    '{start_of_chorus: label="Chorus"}',
    "[C]Hum it [G]low, hum it [D]slow",
    "[C]Till the [G]kettle [D]sings",
    "{end_of_chorus}",
  ].join("\n");
const TRAIN = 801;
const KETTLE = 802;
const FERRY = 803;
const KITE = 804;
const COPY = 805;
const LONG = 806;
const SETLIST = 9001;
const SONGS = [
  { id: TRAIN, chordpro: chart("Ma’s “Late” Train Don't Wait", "G", 96, ["[G]Tin cups on the [C]window sill", "[G]Rain on the [D]platform [G]still"]) },
  { id: KETTLE, chordpro: chart("Copper Kettle Morning", "C", 84, ["[C]Steam on the [F]glass at [C]six", "[F]Toast and a [G]crossword [C]fix"]) },
  { id: FERRY, chordpro: chart("Lanterns On The Ferry", "D", 104, ["[D]Ropes on the [G]rail again", "[D]Gulls on the [A]evening [D]rain"]) },
  { id: KITE, chordpro: chart("Paper Kite Parade", "A", 112, ["[A]String in a [D]knotted hand", "[A]Wind over [E]sugar [A]sand"]) },
  { id: COPY, copy: { id: "copy-dm-801", canSendOn: false, from: { name: "Mike" } }, chordpro: chart("Mike's Borrowed Waltz", "F", 90, ["[F]One two [C]three on the [F]floor", "[Bb]Shoes by the [C]kitchen [F]door"]) },
  {
    id: LONG,
    chordpro: chart(
      "The Extraordinarily Long Ballad Of The Lighthouse Keeper Who Counted Every Single Wave Between Midnight And Morning",
      "E",
      72,
      ["[E]Count the [A]waves in the [E]dark", "[A]Every [B]one leaves a [E]mark"],
    ),
  },
];
const LIBRARY = { songs: SONGS, setlists: [{ id: SETLIST, name: "Porch Set", songIds: [TRAIN, KETTLE] }], seedPrints: { songs: {}, setlists: {} }, lastSongId: LONG };
const titleOf = (id: number) => model.songFromStored(SONGS.find((song) => song.id === id) as Parameters<Model["songFromStored"]>[0]).title;
const TRAIN_TITLE = titleOf(TRAIN);
const KETTLE_TITLE = titleOf(KETTLE);
const KITE_TITLE = titleOf(KITE);
const LONG_TITLE = titleOf(LONG);

const VERSIONS = (id: number) => `leadSheetsScrollVersions.${id}`;
const DRAFT = (id: number, account?: string) => `leadSheetsSongDraft.${id}${account ? `.${account}` : ""}`;
const ASK = "Save this as your version?";
const REFUSAL = "Couldn't save. Free some space and try again.";
const marks = (...at: [number, number][]) => at.map(([time, progress]) => ({ at: time, progress }));
const MINE = { name: "My version", bpm: 96, marks: marks([0, 0], [60, 0.4], [185, 1]), semitones: 1, metronomeBpm: 96, scrollPercent: 100, notation: "notes" };
// src/App.tsx at merge base ab63b5d (mls-int, after 67388b7 added 2 lines); this PR changes App.tsx +3 -3.
const APP_LINES_AT_START = 483;

let apiBase = "";
const site = await openSite(root, "check-save-on-exit", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
const evaluate = <T>(expression: string) => site.evaluate<T>(expression);

async function until(expression: string, what: string, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await evaluate<boolean>(expression)) return;
  throw new Failed(`timed out waiting for ${what} at ${await evaluate<string>("location.hash")}`);
}
const HEADER = `document.querySelector(".shell-header")`;
const CONTROLS = `document.querySelector(".controls")`;
const DIALOG = `document.querySelector("[role=dialog]")`;
const QUESTION = `[...document.querySelectorAll("[role=dialog]")].find((d) => d.querySelector("h2")?.textContent.trim() === ${js(ASK)})`;
const buttonIn = (scope: string, text: string) =>
  `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => (b.textContent.trim() === ${js(text)} || b.getAttribute("aria-label") === ${js(text)}) && b.getClientRects().length > 0)`;
const has = (text: string, scope = "document") => evaluate<boolean>(`!!${buttonIn(scope, text)}`);
async function tap(text: string, scope = "document") {
  const found = await evaluate<boolean>(`(() => { const el = ${buttonIn(scope, text)}; if (!el || el.disabled) return false; el.click(); return true; })()`);
  if (!found) throw new Failed(`no ${text} to tap at ${await evaluate<string>("location.hash")}`);
  await settle();
}
const keyName = () => evaluate<string>(`document.querySelector(".controls .key-name")?.textContent?.trim() ?? ""`);
const sheetName = () => evaluate<string>(`document.querySelector(".sheet .sheet-name")?.textContent?.trim() ?? ""`);
const chip = () => evaluate<string>(`document.querySelector(".shell-header .version-pill [role=radio][aria-checked=true]")?.textContent?.trim() ?? ""`);
const stored = (key: string) => evaluate<string | null>(`localStorage.getItem(${js(key)})`);
const keysLike = (prefix: string) => evaluate<string[]>(`Object.keys(localStorage).filter((key) => key.startsWith(${js(prefix)})).sort()`);
const parsed = async (key: string) => JSON.parse((await stored(key)) ?? "null");
const dialogs = () => evaluate<number>(`[...document.querySelectorAll("[role=dialog], [role=alertdialog]")].filter((d) => d.getClientRects().length > 0).length`);
const question = () =>
  evaluate<{ heading: string; title: string; buttons: string[] } | null>(`(() => {
    const d = ${QUESTION};
    if (!d || !d.getClientRects().length) return null;
    return { heading: d.querySelector("h2").textContent.trim(), title: d.querySelector("h2 + p")?.textContent.trim() ?? "", buttons: [...d.querySelectorAll("button")].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim()) };
  })()`);
async function asked(what: string) {
  await settle(300);
  const shown = await question();
  if (!shown) throw new Failed(`no question after ${what} (at ${await evaluate<string>("location.hash")}, the header reads ${js(await evaluate<string>(`${HEADER}?.innerText.replace(/\\s+/g, " ") ?? ""`))})`);
  return shown;
}
async function answer(text: "Save" | "Don't save") {
  await tap(text, QUESTION);
  await settle(300);
}
const FULL_FOR_VERSIONS = `(() => {
  const real = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (String(key).startsWith("leadSheetsScrollVersions")) throw new DOMException("full", "QuotaExceededError");
    return real.call(this, key, value);
  };
})()`;
const FULL_FOR_DRAFTS = FULL_FOR_VERSIONS.replace("leadSheetsScrollVersions", "leadSheetsSongDraft");

async function load(hash: string) {
  await site.send("Page.navigate", { url: `${origin}/${hash}` });
  await until(`location.hash === ${js(hash)}`, `the address ${hash}`);
  await site.send("Page.reload");
  await until(`!!document.querySelector(".shell-header") && document.readyState === "complete"`, `${hash} to load`, 15000);
  await evaluate(`document.fonts.ready.then(() => true)`);
  await settle(400);
}
async function freshPhone(hash = "#/songs", setup = "") {
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`document.readyState === "complete"`, "the page");
  await evaluate(`localStorage.clear(); localStorage.setItem("leadSheetsTextScale", "1"); localStorage.setItem("leadSheetsLibraryV2", ${js(js(LIBRARY))}); ${setup}; 0`);
  await load(hash);
}
async function go(hash: string, ready = "true") {
  await evaluate(`location.hash = ${js(hash)}`);
  await until(`location.hash === ${js(hash)} && (${ready})`, hash);
  await settle(300);
}
const openSong = (id: number) => go(`#/song/${id}`, `!!document.querySelector(".sheet .sheet-name") && !!document.querySelector(".controls .key-name")`);
async function back() {
  await tap("Back", HEADER);
  await settle(300);
}
const keyUp = () => tap("Transpose up", CONTROLS);
const keyDown = () => tap("Transpose down", CONTROLS);
const escape = async () => {
  await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await settle(300);
};
/** A real mouse tap on the dimmed page, on the side of the screen the question does not cover. */
async function tapOutside() {
  const point = await evaluate<{ x: number; y: number } | null>(`(() => {
    const d = ${QUESTION};
    if (!d) return null;
    const r = d.getBoundingClientRect();
    return r.top > 40 ? { x: innerWidth / 2, y: r.top / 2 } : { x: innerWidth / 2, y: (r.bottom + innerHeight) / 2 };
  })()`);
  if (!point) throw new Failed("no question to tap outside of");
  for (const type of ["mousePressed", "mouseReleased"]) await site.send("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 });
  await settle(300);
}
const width = (pixels: number) => site.send("Emulation.setDeviceMetricsOverride", { width: pixels, height: 740, deviceScaleFactor: 2, mobile: true });
const noSignal = (on: boolean) => site.send("Network.setBlockedURLs", { urls: on ? ["*/api/*"] : [] });
const firstLineTop = () => evaluate<number>(`document.querySelector(".chart .chords, .chart .pair, .chart .lyrics")?.getBoundingClientRect().top ?? NaN`);
const firstChord = () => evaluate<string>(`(document.querySelector(".chart .chords")?.textContent ?? "").trim().split(/\\s+/)[0] ?? ""`);
async function inMetronome(run: () => Promise<void>) {
  await openMetronomeSheet(site);
  await run();
  await tap("Close", DIALOG);
}
async function openChooser() {
  await tap("Scroll settings", CONTROLS);
  await until(`!!${DIALOG}`, "the Scroll sheet");
  await tap("Learn this song", DIALOG);
  await until(`${DIALOG}?.querySelector("h2")?.textContent === "Learn this song"`, "the Learn chooser");
}

type Player = Awaited<ReturnType<typeof passwordPlayer>>;
const SIGNED_IN = "leadSheetsSignedIn";
async function useCookie(player: Player) {
  await site.send("Network.clearBrowserCookies");
  const [cookieName, cookieValue] = player.cookie.split(/=(.*)/s);
  await site.send("Network.setCookie", { name: cookieName, value: cookieValue, url: origin, httpOnly: true, secure: true, sameSite: "Lax" });
}
async function signedInPhone(player: Player, hash = "#/songs") {
  await useCookie(player);
  await freshPhone(hash, `localStorage.setItem(${js(SIGNED_IN)}, "1")`);
  await until(`localStorage.getItem(${js(SIGNED_IN)}) === ${js(player.userId)}`, "the account to answer", 12000);
  await settle(300);
}
/** On a list screen the inbox asks the server again when the page shows; with the cookie gone it answers 401 and the session ends: the mark stays and the session-ended key is set. */
async function lose401() {
  await site.send("Network.clearBrowserCookies");
  await evaluate(`document.dispatchEvent(new Event("visibilitychange")); 0`);
  await until(`localStorage.getItem("leadSheetsSessionEnded") !== null && localStorage.getItem(${js(SIGNED_IN)}) !== null`, "the session to end with the mark kept", 12000);
  await settle(400);
}
/** Sign out from Settings, Account, then back to the screen under Settings. */
async function signOutHere() {
  await tap("Settings", HEADER);
  await until(`!!document.querySelector(".settings")`, "Settings");
  await tap("Account", `document.querySelector(".settings")`);
  // Re-pin (signin-move-songs fix round 1): LIBRARY was seeded with no account, so the first look at the account step after
  // signing in is the Move-songs ask; tap Not now (the songs stay on the phone) so the account screen and Sign out show.
  const sheet = `document.querySelector(".account-sheet")`;
  await until(
    `(() => { const no = ${buttonIn(sheet, "Not now")}; if (no) { if (!no.disabled) no.click(); return false; } return !!${buttonIn("document", "Sign out")}; })()`,
    "the Account sheet",
  );
  await tap("Sign out");
  await until(`localStorage.getItem(${js(SIGNED_IN)}) === null`, "the phone to sign out", 12000);
  await evaluate(`document.querySelector(".account-sheet .account-close")?.click(); 0`);
  await until(`!document.querySelector(".account-sheet")`, "the Account sheet to close");
  await evaluate(`history.back(); 0`);
  await until(`!document.querySelector(".settings")`, "Settings to close");
  await settle(300);
}
/** Sign in from Settings by @name and password, in the app with no reload, then back to the screen under Settings. */
async function signInHere(player: Player) {
  const sheet = `document.querySelector(".account-sheet")`;
  await tap("Settings", HEADER);
  await until(`!!document.querySelector(".settings")`, "Settings");
  await tap("Sign in", `document.querySelector(".settings [role=group][aria-label=Account]")`);
  await until(`${sheet}?.dataset.step === "start"`, "the sign-in sheet");
  await tap("Sign in with a password", sheet);
  await until(`${sheet}?.dataset.step === "password"`, "the password screen");
  for (const [label, text] of [["Your @name", player.handle], ["Password", "violet tram 42 lantern"]]) {
    await evaluate(`[...${sheet}.querySelectorAll("label")].find((l) => l.textContent.trim() === ${js(label)}).control.focus(); 0`);
    await site.send("Input.insertText", { text });
  }
  await tap("Sign in", sheet);
  await until(`${sheet}?.dataset.step === "account"`, "the signed-in account screen", 40000);
  await until(`localStorage.getItem(${js(SIGNED_IN)}) === ${js(player.userId)}`, "the account to answer", 12000);
  await evaluate(`${sheet}.querySelector(".account-close")?.click(); 0`);
  await until(`!${sheet}`, "the Account sheet to close");
  await evaluate(`history.back(); 0`);
  await until(`!document.querySelector(".settings")`, "Settings to close");
  await settle(300);
}
/** A new session for an account that signed out, by its password, as signing in again on the phone makes one. */
async function sessionFor(player: Player): Promise<Player> {
  const phone = new Phone(base);
  const salt = (await phone.call("/api/auth/password/salt", { handle: player.handle }, { origin })).body.salt as string;
  const signed = await phone.call("/api/auth/password/sign-in", { handle: player.handle, key: await passwordKey("violet tram 42 lantern", salt) }, { origin });
  if (signed.status !== 200) throw new Failed(`${player.name} signing in again answered ${signed.status}`);
  return Object.assign(phone, { name: player.name, handle: player.handle, userId: player.userId });
}
/** Another account signs in on the same phone, keeping everything the phone stores. */
async function switchTo(player: Player) {
  await useCookie(player);
  await evaluate(`localStorage.setItem(${js(SIGNED_IN)}, "1"); 0`);
  await load("#/songs");
  await until(`localStorage.getItem(${js(SIGNED_IN)}) === ${js(player.userId)}`, "the account to answer", 12000);
  await settle(300);
}

const STAND_INS = `(() => {
  window.__errors = [];
  addEventListener("error", (event) => window.__errors.push(String(event.message)));
  addEventListener("unhandledrejection", (event) => window.__errors.push(String(event.reason)));
  // With __holdMe set, /api/me waits for __releaseMe, so a case can act while the phone cannot name its account yet.
  const realFetch = window.fetch.bind(window);
  let held = [];
  window.__releaseMe = () => {
    localStorage.removeItem("__holdMe");
    for (const go of held.splice(0)) go();
  };
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (localStorage.getItem("__holdMe") === "1" && /\\/api\\/me(\\?|$)/.test(url)) return new Promise((go) => held.push(go)).then(() => realFetch(input, init));
    return realFetch(input, init);
  };
})()`;

/** Seeded random numbers, so a failing draft can be found again from the seed it prints. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

try {
  await width(360);
  await site.send("Page.enable");
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: STAND_INS });

  await test("X1 no bar, no shift: Key plus, a view change, a scroll speed and a metronome speed change leave no Revert, no Save, no .song-line, and the chart where it was", async () => {
    await freshPhone();
    await openSong(TRAIN);
    const top = await firstLineTop();
    const startKey = await keyName();
    await keyUp();
    await tap("Nashville", CONTROLS);
    await tap("Scroll settings", CONTROLS);
    await tap("Scroll faster", DIALOG);
    await escape();
    await inMetronome(() => tap("Faster metronome", DIALOG));
    const draft = await parsed(DRAFT(TRAIN));
    expect(!!draft && draft.semitones === 1 && draft.notation === "nashville" && draft.scrollPercent !== 100 && (await keyName()) !== startKey, `the four changes are not all applied: ${js(draft)}`);
    const words = await evaluate<string[]>(`[...${HEADER}.querySelectorAll("button")].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim())`);
    expect(!words.includes("Revert") && !words.includes("Save"), `the header shows ${js(words.filter((w) => w === "Revert" || w === "Save"))}`);
    expect(!(await evaluate<boolean>(`!!document.querySelector(".song-line")`)), "a .song-line is on screen");
    const after = await firstLineTop();
    expect(Math.abs(after - top) < 0.5, `the first chart line moved from ${top} to ${after}`);
  });

  await test("X2 Back asks once: the list shows with one question naming the song and exactly Save and Don't save; an untouched or undone song asks nothing", async () => {
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    await back();
    const shown = await asked("Back");
    expect((await evaluate<string>("location.hash")) === "#/songs" && (await evaluate<boolean>(`!!document.querySelector(".song-row")`)), `Back went to ${await evaluate<string>("location.hash")} with no list`);
    expect((await dialogs()) === 1, `${await dialogs()} dialogs are open`);
    expect(shown.heading === ASK && shown.title === TRAIN_TITLE, `the question reads ${js(shown)}`);
    expect(js([...shown.buttons].sort()) === js(["Don't save", "Save"]), `the question's buttons are ${js(shown.buttons)}`);
    await answer("Don't save");
    await openSong(KETTLE);
    await back();
    expect((await dialogs()) === 0, "an untouched song asked");
    await openSong(KETTLE);
    await keyUp();
    await keyDown();
    await back();
    expect((await dialogs()) === 0, "a song changed and changed back asked");
  });

  await test("X3 every way out: history.back(), a typed #/setlists and a move straight to another song each ask once for the song left", async () => {
    await freshPhone();
    for (const [how, leave, lands] of [
      ["history.back()", "history.back()", "#/songs"],
      ["the address #/setlists", `location.hash = "#/setlists"`, "#/setlists"],
      ["a move to another song", `location.hash = "#/song/${KETTLE}"`, `#/song/${KETTLE}`],
    ] as const) {
      await openSong(TRAIN);
      await keyUp();
      await evaluate(`${leave}; 0`);
      await until(`location.hash === ${js(lands)}`, `the move by ${how}`);
      const shown = await asked(how);
      expect((await dialogs()) === 1 && shown.title === TRAIN_TITLE, `after ${how} the question names ${js(shown.title)} with ${await dialogs()} dialogs`);
      await answer("Don't save");
    }
  });

  await test("X4 first Save: one version named My version in use with the new key, no draft, the same songs in the library, one row in My Songs", async () => {
    await freshPhone();
    const before = JSON.parse((await stored("leadSheetsLibraryV2")) ?? "{}").songs.map((song: { id: number }) => song.id);
    await openSong(TRAIN);
    await keyUp();
    const moved = await keyName();
    await back();
    await asked("Back");
    await answer("Save");
    expect((await dialogs()) === 0, "the question stayed open after Save");
    const saved = await parsed(VERSIONS(TRAIN));
    expect(saved?.versions?.length === 1 && saved.versions[0].name === "My version" && saved.versions[0].semitones === 1 && saved.selected === 0, `the versions key holds ${js(saved)}`);
    expect((await keysLike(DRAFT(TRAIN))).length === 0, `a draft is left: ${js(await keysLike(DRAFT(TRAIN)))}`);
    const after = JSON.parse((await stored("leadSheetsLibraryV2")) ?? "{}").songs.map((song: { id: number }) => song.id);
    expect(js(after) === js(before), `the library's song ids went from ${js(before)} to ${js(after)}`);
    const rows = await evaluate<number>(`[...document.querySelectorAll(".song-row .song-title")].filter((el) => el.textContent.trim() === ${js(TRAIN_TITLE)}).length`);
    expect(rows === 1, `My Songs shows ${rows} rows for the song`);
    await openSong(TRAIN);
    expect((await keyName()) === moved && (await chip()) === "My version", `the song reopens in ${await keyName()} (want ${moved}) with the pill at ${js(await chip())}`);
  });

  await test("X5 Live moves: Next and Prev never ask and keep the change; Back out of Live asks for the song on screen", async () => {
    await freshPhone(`#/live/${SETLIST}/0`);
    await until(`!!document.querySelector(".sheet .sheet-name")`, "the live song");
    await keyUp();
    const moved = await keyName();
    await tap("Next song");
    await until(`location.hash === "#/live/${SETLIST}/1"`, "song 1");
    await settle(300);
    expect((await dialogs()) === 0, "Next asked");
    expect((await stored(DRAFT(TRAIN))) !== null, "the change to song 0 is gone after Next");
    expect((await sheetName()) === KETTLE_TITLE, `song 1 shows ${js(await sheetName())}`);
    await tap("Previous song");
    await until(`location.hash === "#/live/${SETLIST}/0"`, "song 0");
    await settle(300);
    expect((await dialogs()) === 0 && (await keyName()) === moved, `back on song 0 the key reads ${await keyName()} (want ${moved}) with ${await dialogs()} dialogs`);
    await back();
    const shown = await asked("Back out of Live");
    expect(shown.title === TRAIN_TITLE, `the question names ${js(shown.title)}`);
    await answer("Don't save");
  });

  await test("X6 decide later: a tap outside or Escape closes the question where the page is and keeps the change, which asks again", async () => {
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    const moved = await keyName();
    await back();
    await asked("Back");
    await tapOutside();
    expect((await dialogs()) === 0 && (await evaluate<string>("location.hash")) === "#/songs", `a tap outside left ${await dialogs()} dialogs at ${await evaluate<string>("location.hash")}`);
    expect((await stored(DRAFT(TRAIN))) !== null, "a tap outside dropped the change");
    await openSong(TRAIN);
    expect((await keyName()) === moved, `after a tap outside the song opens in ${await keyName()}, not ${moved}`);
    await back();
    await asked("Back after a tap outside");
    await escape();
    expect((await dialogs()) === 0 && (await evaluate<string>("location.hash")) === "#/songs" && (await stored(DRAFT(TRAIN))) !== null, "Escape did not close the question and keep the change");
    await openSong(TRAIN);
    expect((await keyName()) === moved, `after Escape the song opens in ${await keyName()}, not ${moved}`);
    await back();
    await asked("Back after Escape");
    await answer("Don't save");
  });

  await test("X7 Don't save: the draft goes, the versions key is byte-equal, the song reopens as it was", async () => {
    const seeded = js({ versions: [{ ...MINE, name: "Sunday", semitones: 2 }], selected: 0 });
    await freshPhone("#/songs", `localStorage.setItem(${js(VERSIONS(TRAIN))}, ${js(seeded)})`);
    await openSong(TRAIN);
    const was = await keyName();
    const before = await stored(VERSIONS(TRAIN));
    await keyUp();
    await back();
    await asked("Back");
    await answer("Don't save");
    expect((await keysLike(DRAFT(TRAIN))).length === 0, "the draft is still stored");
    expect((await stored(VERSIONS(TRAIN))) === before, `the versions key changed to ${await stored(VERSIONS(TRAIN))}`);
    await openSong(TRAIN);
    expect((await keyName()) === was, `the song reopens in ${await keyName()}, not ${was}`);
  });

  await test("X8 where Save goes: over My version in use; from the original with a version stored, a new My version 2 in use", async () => {
    await freshPhone("#/songs", `localStorage.setItem(${js(VERSIONS(TRAIN))}, ${js(js({ versions: [MINE], selected: 0 }))})`);
    await openSong(TRAIN);
    await keyUp();
    await back();
    await asked("Back with My version in use");
    await answer("Save");
    const over = await parsed(VERSIONS(TRAIN));
    expect(over?.versions?.length === 1 && over.versions[0].name === "My version" && over.versions[0].semitones === 2 && over.selected === 0, `with My version in use Save stored ${js(over)}`);

    await freshPhone("#/songs", `localStorage.setItem(${js(VERSIONS(TRAIN))}, ${js(js({ versions: [MINE], selected: null }))})`);
    const first = js((await parsed(VERSIONS(TRAIN))).versions[0]);
    await openSong(TRAIN);
    await keyUp();
    await keyUp();
    await back();
    await asked("Back with the original in use");
    await answer("Save");
    const added = await parsed(VERSIONS(TRAIN));
    expect(added?.versions?.length === 2 && js(added.versions[0]) === first, `the first version is now ${js(added?.versions?.[0])}`);
    expect(added?.versions?.[1]?.name === "My version 2" && added.versions[1].semitones === 2 && added.selected === 1, `the new version is ${js(added?.versions?.[1])} with selected ${added?.selected}`);
  });

  await test("X9 a switch asks first: a pick waits for the answer; Save keeps the change in the version, Don't save drops it, a tap outside keeps both", async () => {
    const seeded = js({ versions: [MINE], selected: 0 });
    const setUp = async () => {
      await freshPhone("#/songs", `localStorage.setItem(${js(VERSIONS(TRAIN))}, ${js(seeded)})`);
      await openSong(TRAIN);
      await keyUp();
      await tap("Original", HEADER);
      await asked("a pick of the original");
      const pending = await parsed(VERSIONS(TRAIN));
      expect(pending?.selected === 0 && (await chip()) === "My version", `the pick happened before the answer: selected ${pending?.selected}, pill ${js(await chip())}`);
    };
    await setUp();
    await answer("Save");
    const saved = await parsed(VERSIONS(TRAIN));
    expect(saved?.versions?.[0]?.semitones === 2 && saved.selected === null && (await chip()) === "Original", `after Save: ${js(saved)}, pill ${js(await chip())}`);

    await setUp();
    const before = js((await parsed(VERSIONS(TRAIN))).versions[0]);
    await answer("Don't save");
    const dropped = await parsed(VERSIONS(TRAIN));
    expect(js(dropped?.versions?.[0]) === before && dropped.selected === null && (await keysLike(DRAFT(TRAIN))).length === 0, `after Don't save: ${js(dropped)}`);

    await setUp();
    const moved = await keyName();
    await tapOutside();
    const kept = await parsed(VERSIONS(TRAIN));
    expect((await dialogs()) === 0 && kept?.selected === 0 && (await chip()) === "My version" && (await keyName()) === moved, `after a tap outside: selected ${kept?.selected}, pill ${js(await chip())}, key ${await keyName()} (want ${moved})`);
  });

  const sam = await passwordPlayer(base, origin, "Sam Rivera", "samrivera");
  const mike = await passwordPlayer(base, origin, "Mike Bass", "mikebass");

  await test("X10 locked songs: a friend's copy and a band song never ask and keep nothing, while the player's own song asks", async () => {
    const terry = await passwordPlayer(base, origin, "Terry Keys", "terrykeys");
    const bandId = (await terry.call("/api/bands/create", { name: "The Porch Lights" })).body.bandId as string;
    const code = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
    const shared = await terry.call("/api/bands/library/share-song", { bandId, song: { chordpro: chart("Harbor Bell Hymn", "Bb", 70, ["[Bb]Bell on the [Eb]harbor [Bb]wall", "[Eb]Ring for the [F]ones who [Bb]call"]) }, choice: "public", localId: null }, { "x-song-shape": "chordpro" });
    if (shared.status !== 200) throw new Failed(`the band share answered ${shared.status}`);
    const songId = shared.body.songId as string;
    await signedInPhone(sam);
    const joined = await evaluate<number>(`fetch("/api/bands/join", { method: "POST", headers: { "content-type": "application/json", "x-song-shape": "chordpro" }, body: ${js(js({ code }))} }).then((r) => r.status)`);
    if (joined !== 200) throw new Failed(`joining the band answered ${joined}`);
    await go(`#/band/${bandId}?s=songs`, `document.querySelectorAll(".band-library-songs li").length === 1`);
    await openSong(TRAIN);
    await keyUp();
    await back();
    await asked("leaving the player's own song");
    await answer("Don't save");
    const locked = [
      { name: "the friend's copy", hash: `#/song/${COPY}` },
      { name: "the band song", hash: `#/band/${bandId}/song/${songId}` },
    ];
    for (const song of locked) {
      const versionsBefore = await keysLike("leadSheetsScrollVersions");
      await go(song.hash, `!!document.querySelector(".sheet .sheet-name") && !!document.querySelector(".controls .key-name")`);
      const was = await keyName();
      await keyUp();
      expect((await keyName()) !== was, `Key plus does nothing on ${song.name}`);
      await back();
      expect((await dialogs()) === 0, `leaving ${song.name} asked`);
      expect((await keysLike("leadSheetsSongDraft")).length === 0, `${song.name} stored a draft: ${js(await keysLike("leadSheetsSongDraft"))}`);
      expect(js(await keysLike("leadSheetsScrollVersions")) === js(versionsBefore), `${song.name} wrote a versions key`);
    }
  });

  await test("X11 no room: a refused Save keeps the question open with Couldn't save as an alert and the change kept; Don't save still closes it", async () => {
    await site.send("Network.clearBrowserCookies");
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    await back();
    await asked("Back");
    await evaluate(FULL_FOR_VERSIONS);
    await answer("Save");
    const alert = await evaluate<string>(`[...(${QUESTION}?.querySelectorAll("[role=alert]") ?? [])].map((el) => el.textContent.trim()).join(" | ")`);
    expect((await question()) !== null && alert === REFUSAL, `after a refused Save the question is ${js(await question())} with the alert ${js(alert)}`);
    expect((await stored(DRAFT(TRAIN))) !== null && (await stored(VERSIONS(TRAIN))) === null, "the refused Save lost the change or wrote a version");
    await answer("Don't save");
    expect((await dialogs()) === 0 && (await keysLike(DRAFT(TRAIN))).length === 0, "Don't save after a refusal did not close the question and drop the change");
  });

  await test("X12 shared phone: account A's change stays A's through a sign-out, the signed-out player and account B, and asks again when A is back", async () => {
    await signedInPhone(sam);
    await openSong(TRAIN);
    const was = await keyName();
    await keyUp();
    const moved = await keyName();
    await signOutHere();
    expect((await question()) === null && (await evaluate<string>("location.hash")) === `#/song/${TRAIN}`, `signing out on the song page asked, or left the song for ${await evaluate<string>("location.hash")}`);
    expect((await keyName()) === was, `signed out the song shows ${await keyName()}, not ${was}`);
    await back();
    expect((await dialogs()) === 0, "signed out, leaving the song asked");
    await switchTo(mike);
    await openSong(TRAIN);
    expect((await keyName()) === was, `account B sees ${await keyName()}, not ${was}`);
    await back();
    expect((await dialogs()) === 0, "account B was asked about account A's change");
    await switchTo(await sessionFor(sam));
    await openSong(TRAIN);
    expect((await keyName()) === moved, `back as account A the song shows ${await keyName()}, not ${moved}`);
    await back();
    const shown = await asked("account A leaving");
    expect(shown.title === TRAIN_TITLE, `account A's question names ${js(shown.title)}`);
    expect(js(await keysLike(DRAFT(TRAIN))) === js([DRAFT(TRAIN, sam.userId)]), `the drafts are ${js(await keysLike(DRAFT(TRAIN)))}`);
    await answer("Don't save");
  });

  await test("X13 sign-out while asked: a 401 keeps the question and A's change, and writes nothing; A's change stays under A's key", async () => {
    await signedInPhone(await sessionFor(sam));
    await openSong(TRAIN);
    await keyUp();
    const mine = await stored(DRAFT(TRAIN, sam.userId));
    await back();
    await asked("Back");
    const versions = await stored(VERSIONS(TRAIN));
    await lose401();
    expect((await question())?.title === TRAIN_TITLE, "the question closed after the session ended");
    expect((await stored(VERSIONS(TRAIN))) === versions, `the versions key changed to ${await stored(VERSIONS(TRAIN))}`);
    expect(mine !== null && (await stored(DRAFT(TRAIN, sam.userId))) === mine, "account A's change is gone or rewritten");
    expect((await stored(DRAFT(TRAIN))) === null, `the signed-out draft key holds ${await stored(DRAFT(TRAIN))}`);
  });

  await test("X14 reload with no network: the change is still applied, leaving asks, and Save works offline", async () => {
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    const moved = await keyName();
    await noSignal(true);
    try {
      await load(`#/song/${TRAIN}`);
      expect((await keyName()) === moved, `after a reload with no network the key reads ${await keyName()}, not ${moved}`);
      await back();
      await asked("Back after the reload");
      await answer("Save");
      const saved = await parsed(VERSIONS(TRAIN));
      expect(saved?.versions?.[0]?.semitones === 1 && saved.selected === 0 && (await stored(DRAFT(TRAIN))) === null, `with no network Save stored ${js(saved)}`);
    } finally {
      await noSignal(false);
    }
  });

  await test("X15 deleted song: a changed song the player made, deleted from More, opens no question and leaves no draft", async () => {
    await freshPhone();
    await openSong(KITE);
    await keyUp();
    await back();
    const shown = await asked("leaving the song before the delete");
    expect(shown.title === KITE_TITLE, `the question names ${js(shown.title)}`);
    await escape();
    await openSong(KITE);
    await tap("More", HEADER);
    await tap("Delete");
    await until(`!!document.querySelector("[role=alertdialog] button.is-danger")`, "the Delete sheet");
    await evaluate(`document.querySelector("[role=alertdialog] button.is-danger").click()`);
    await until(`location.hash === "#/songs"`, "the list after Delete");
    await settle(400);
    expect((await dialogs()) === 0, `${await dialogs()} dialogs are open after the delete`);
    expect((await keysLike(DRAFT(KITE))).length === 0, `drafts are left: ${js(await keysLike(DRAFT(KITE)))}`);
  });

  await test("X16 fits and reads: a named modal dialog with focus inside, two 44 px buttons on one line, nothing clipped at 360, 390, 768, 1024, 1280 and 1440, 4.5:1 in stage, day and contrast", async () => {
    for (const pixels of [360, 390, 768, 1024, 1280, 1440]) {
      await width(pixels);
      for (const id of [TRAIN, LONG]) {
        await freshPhone();
        await openSong(id);
        await keyUp();
        await back();
        await asked(`Back at ${pixels} px`);
        const fit = await evaluate<{ modal: string | null; named: string; focus: boolean; boxes: { h: number; top: number; lines: number; clipped: boolean }[]; inside: boolean; page: number; wide: number }>(`(() => {
          const d = ${QUESTION};
          const r = d.getBoundingClientRect();
          const boxes = [...d.querySelectorAll("button")].map((b) => {
            const box = b.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(b);
            const tops = new Set([...range.getClientRects()].map((line) => Math.round(line.top)));
            return { h: box.height, top: Math.round(box.top), lines: tops.size, clipped: b.scrollWidth > b.clientWidth + 1 || box.left < 0 || box.right > innerWidth };
          });
          return { modal: d.getAttribute("aria-modal"), named: document.getElementById(d.getAttribute("aria-labelledby") ?? "")?.textContent.trim() ?? "", focus: d.contains(document.activeElement), boxes, inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, page: document.documentElement.scrollWidth, wide: innerWidth };
        })()`);
        const at = `at ${pixels} px${id === LONG ? " with a long title" : ""}`;
        expect(fit.modal === "true" && fit.named === ASK && fit.focus, `${at} the dialog is modal ${fit.modal}, named ${js(fit.named)}, focus inside ${fit.focus}`);
        expect(fit.boxes.length === 2 && fit.boxes.every((box) => box.h >= 44 && box.lines === 1 && !box.clipped) && fit.boxes[0].top === fit.boxes[1].top, `${at} the buttons measure ${js(fit.boxes)}`);
        expect(fit.inside && fit.page <= fit.wide, `${at} the dialog runs off the screen or the page is ${fit.page} px wide`);
        if (id === LONG) {
          const title = await evaluate<string>(`${QUESTION}.querySelector("h2 + p").textContent.trim()`);
          expect(title === LONG_TITLE, `${at} the question names ${js(title)}`);
        }
        await answer("Don't save");
      }
    }
    await width(360);
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    await back();
    await asked("Back for the contrast");
    for (const theme of ["stage", "day", "contrast"]) {
      await evaluate(`document.documentElement.dataset.theme = ${js(theme)}; 0`);
      await settle(150);
      const ratios = await evaluate<{ text: string; ratio: number }[]>(`(() => {
        const rgba = (value) => { const m = value.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
        const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
        const fill = (el) => { const chain = []; for (let at = el; at; at = at.parentElement) chain.push(rgba(getComputedStyle(at).backgroundColor)); return chain.reverse().reduce((under, top) => over(top, under), { r: 255, g: 255, b: 255, a: 1 }); };
        const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
        return [...${QUESTION}.querySelectorAll("button")].map((b) => {
          const back = fill(b);
          const text = over(rgba(getComputedStyle(b).color), back);
          const [hi, lo] = [lum(text), lum(back)].sort((x, y) => y - x);
          return { text: b.textContent.trim(), ratio: (hi + 0.05) / (lo + 0.05) };
        });
      })()`);
      expect(ratios.length === 2 && ratios.every((each) => each.ratio >= 4.5), `in ${theme} the buttons reach ${js(ratios.map((each) => `${each.text} ${each.ratio.toFixed(2)}`))}`);
    }
    await evaluate(`delete document.documentElement.dataset.theme; 0`);
    await answer("Don't save");
  });

  await test("X17 a taught take: Done, leave, Save stores marks ending at progress 1 and the bpm; Don't save stores nothing", async () => {
    for (const choice of ["Save", "Don't save"] as const) {
      await freshPhone();
      await openSong(TRAIN);
      await openChooser();
      await tap("Learn by user", DIALOG);
      await until(`!!document.querySelector(".teach-bar")`, "the take bar");
      await settle(1200);
      await tap("Done", `document.querySelector(".teach-bar")`);
      expect((await stored(VERSIONS(TRAIN))) === null, "Done stored a version");
      await back();
      await asked(`Back after the take (${choice})`);
      await answer(choice);
      const saved = await parsed(VERSIONS(TRAIN));
      if (choice === "Save") {
        const version = saved?.versions?.[0];
        expect(Array.isArray(version?.marks) && version.marks.length >= 2 && version.marks[version.marks.length - 1].progress === 1 && typeof version.bpm === "number" && version.bpm > 0, `Save stored ${js(version)}`);
      } else {
        expect(saved === null && (await keysLike(DRAFT(TRAIN))).length === 0, `Don't save left ${js(saved)} and drafts ${js(await keysLike(DRAFT(TRAIN)))}`);
      }
    }
  });

  await test("X18 old data: an old V1, three named versions with the second in use and an older build's draft open as they were, and reading rewrites nothing", async () => {
    const V1 = js({ versions: [{ name: "V1", bpm: 96, marks: marks([0, 0], [185, 1]) }], selected: 0 });
    const THREE = js({ versions: [{ name: "Early", bpm: 90, marks: marks([0, 0], [190, 1]) }, { name: "Gig take", bpm: 96, marks: marks([0, 0], [70, 0.5], [185, 1]), semitones: 2 }, { name: "Slow", bpm: 80, marks: marks([0, 0], [220, 1]) }], selected: 1 });
    const OLD_DRAFT = js({ semitones: 3, bpm: 96, scrollPercent: 100, notation: "notes", plan: null });
    await freshPhone("#/songs", `localStorage.setItem(${js(VERSIONS(TRAIN))}, ${js(V1)}); localStorage.setItem(${js(VERSIONS(KETTLE))}, ${js(THREE)}); localStorage.setItem(${js(DRAFT(FERRY))}, ${js(OLD_DRAFT)})`);
    await openSong(TRAIN);
    expect((await chip()) === "My version", `the old V1 shows the pill at ${js(await chip())}`);
    await back();
    await openSong(KETTLE);
    expect((await chip()) === "My version" && (await keyName()) === "D major", `three versions show pill ${js(await chip())} and key ${js(await keyName())}, not the second`);
    await back();
    expect((await dialogs()) === 0, "leaving an unchanged old song asked");
    expect((await stored(VERSIONS(TRAIN))) === V1 && (await stored(VERSIONS(KETTLE))) === THREE, "opening and leaving rewrote stored versions");
    await openSong(FERRY);
    const shownKey = await keyName();
    await back();
    const shown = await asked("leaving the song with an older build's draft");
    expect(shown.title === titleOf(FERRY) && shownKey === "F major", `the older draft opened in ${shownKey}, not F major (D up 3), and the question names ${js(shown.title)}`);
    await escape();
    expect((await stored(DRAFT(FERRY))) === OLD_DRAFT, `the older build's draft was rewritten to ${await stored(DRAFT(FERRY))}`);
  });

  await test("X19 account not named yet: with /api/* unreachable at launch, Save writes the version and nothing lands in the signed-out draft key", async () => {
    await useCookie(sam);
    await noSignal(true);
    try {
      await freshPhone("#/songs", `localStorage.setItem(${js(SIGNED_IN)}, "1")`);
      await openSong(TRAIN);
      await keyUp();
      expect((await stored(DRAFT(TRAIN))) === null, `the change went to the signed-out key: ${await stored(DRAFT(TRAIN))}`);
      await back();
      await asked("Back");
      await answer("Save");
      const saved = await parsed(VERSIONS(TRAIN));
      expect(saved?.versions?.[0]?.semitones === 1 && saved.selected === 0, `Save stored ${js(saved)}`);
      expect((await keysLike("leadSheetsSongDraft")).length === 0, `drafts are stored: ${js(await keysLike("leadSheetsSongDraft"))}`);
    } finally {
      await noSignal(false);
    }
  });

  /** Asked while /api/me has not answered, then it answers: as the account (sam) or 401 (signed out). */
  async function askedBeforeNamed(answers: "account" | "401") {
    await useCookie(await sessionFor(sam));
    await freshPhone("#/songs", `localStorage.setItem(${js(SIGNED_IN)}, "1"); localStorage.setItem("__holdMe", "1")`);
    await openSong(TRAIN);
    const original = await keyName();
    await keyUp();
    await back();
    const before = await asked("Back while the account is not named");
    expect(before.title === TRAIN_TITLE, `the question names ${js(before.title)}`);
    expect((await stored(SIGNED_IN)) === "1" && (await stored(DRAFT(TRAIN, sam.userId))) === null, `the account answered before the question: mark ${await stored(SIGNED_IN)}`);
    if (answers === "401") await site.send("Network.clearBrowserCookies");
    await evaluate(`window.__releaseMe(); 0`);
    await until(`localStorage.getItem(${js(SIGNED_IN)}) === ${answers === "401" ? `"1" && localStorage.getItem("leadSheetsSessionEnded") !== null` : js(sam.userId)}`, "the account to answer", 12000);
    await settle(400);
    const after = await question();
    expect(after?.title === TRAIN_TITLE, `once /api/me answered (${answers}) the open question ${after ? `names ${js(after.title)}` : "closed"}`);
    return original;
  }
  await test("X19b asked before the account is named: the question stays open when /api/me answers, Save writes the version and leaves no draft under any key", async () => {
    try {
      await askedBeforeNamed("account");
      await answer("Save");
      const saved = await parsed(VERSIONS(TRAIN));
      expect(saved?.versions?.[0]?.semitones === 1 && saved.selected === 0, `Save stored ${js(saved)}`);
      expect((await keysLike("leadSheetsSongDraft")).length === 0, `drafts are stored: ${js(await keysLike("leadSheetsSongDraft"))}`);
    } finally {
      await evaluate(`window.__releaseMe?.(); 0`).catch(() => undefined);
    }
  });
  await test("X19b-drop asked before the account is named, then Don't save: the song opens in its own key and Back asks nothing", async () => {
    try {
      const original = await askedBeforeNamed("account");
      await answer("Don't save");
      expect((await keysLike("leadSheetsSongDraft")).length === 0, `after Don't save drafts are stored: ${js(await keysLike("leadSheetsSongDraft"))}`);
      await openSong(TRAIN);
      expect((await keyName()) === original, `the key reads ${await keyName()}, not ${original}`);
      await back();
      expect((await dialogs()) === 0, "Back asked again after Don't save");
    } finally {
      await evaluate(`window.__releaseMe?.(); 0`).catch(() => undefined);
    }
  });
  await test("X19b-401 asked before the account is named, then /api/me answers 401: the change stays on the phone under the kept mark, the question stays, and Don't save leaves nothing", async () => {
    try {
      const original = await askedBeforeNamed("401");
      await answer("Don't save");
      expect((await keysLike("leadSheetsSongDraft")).length === 0, `after Don't save drafts are stored: ${js(await keysLike("leadSheetsSongDraft"))}`);
      await openSong(TRAIN);
      expect((await keyName()) === original, `the key reads ${await keyName()}, not ${original}`);
      await back();
      expect((await question()) === null, "Back asked again after Don't save");
    } finally {
      await evaluate(`window.__releaseMe?.(); 0`).catch(() => undefined);
    }
  });

  await test("X20 same bytes as before: 500 seeded drafts saved over the version in use store exactly the documented fields", async () => {
    const seed = Number(process.env.SAVE_SEED ?? 20261129);
    const next = random(seed);
    const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
    const int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
    const saveChange = (model as Partial<Model>).saveChange;
    if (typeof saveChange !== "function") throw new Failed(`seed ${seed}: song-version.ts has no Save for a song left with a change (no saveChange)`);
    const ref = "local/801" as const;
    for (let i = 0; i < 500; i += 1) {
      store.clear();
      const timed = next() < 0.5;
      const plan = timed ? { bpm: int(50, 200), marks: marks([0, 0], [int(30, 90), 0.4], [int(120, 300), 1]), ...(next() < 0.4 ? { tempo: [{ at: 0, bpm: int(60, 140) }, { at: 50, bpm: int(60, 140) }] } : {}) } : null;
      const learned = timed && next() < 0.4 ? { beatsPerBar: 4, downbeat: int(0, 4), beats: [1, 1.5, 2], sections: [{ heading: "VERSE 1", at: 0 }, { heading: "CHORUS", at: int(20, 60) }], vocals: [{ start: 1, end: int(5, 20) }] } : undefined;
      const data = next() < 0.4 ? { ...(next() < 0.7 ? { tempo: int(60, 180) } : {}), ...(next() < 0.5 ? { officialRuntimeSec: int(90, 400) } : {}), timeSignature: pick(["4/4", "3/4", "6/8"]) } : undefined;
      const draft = {
        semitones: int(-11, 11),
        bpm: next() < 0.2 ? null : int(40, 220),
        scrollPercent: pick([50, 75, 90, 100, 110, 125, 150, 200]),
        notation: pick(["notes", "nashville", "chords"] as const),
        plan,
        ...(learned ? { learned } : {}),
        ...(data ? { data } : {}),
      };
      const count = int(1, 3);
      const selected = int(0, count - 1);
      const names = ["My version", "Sunday", "Gig take"];
      model.saveScrollVersions(ref, { versions: names.slice(0, count).map((name, k) => ({ name, bpm: 90 + k, marks: marks([0, 0], [180, 1]), semitones: k })), selected });
      const others = (JSON.parse(store.get(VERSIONS(TRAIN)) ?? "{}").versions as unknown[]).map((each) => js(each));
      store.set(DRAFT(TRAIN, "acct-x"), js(draft));
      const written = saveChange({ keeper: "acct-x", ref, draft, selected, over: model.loadScrollVersions(ref).versions[selected] });
      const raw = JSON.parse(store.get(VERSIONS(TRAIN)) ?? "{}");
      const want: Record<string, unknown> = { name: names[selected] };
      if (plan) {
        want.bpm = plan.bpm;
        want.marks = plan.marks;
        if (plan.tempo) want.tempo = plan.tempo;
      }
      if (learned) want.learned = learned;
      want.semitones = draft.semitones;
      if (draft.bpm !== null) want.metronomeBpm = draft.bpm;
      want.scrollPercent = draft.scrollPercent;
      want.notation = draft.notation === "chords" ? "notes" : draft.notation;
      if (data) want.data = data;
      if (!plan) {
        want.bpm = 100.5;
        want.marks = marks([0, 0], [240, 1]);
      }
      if (draft.notation === "chords") want.chordsOnly = true;
      const got = js(raw.versions?.[selected]);
      if (!written || got !== js(want) || raw.selected !== selected || raw.versions.length !== count || raw.versions.some((each: unknown, k: number) => k !== selected && js(each) !== others[k]) || store.has(DRAFT(TRAIN, "acct-x"))) {
        throw new Failed(`seed ${seed}, draft ${i}: stored ${got} with selected ${raw.selected}, want ${js(want)}`);
      }
    }
  });

  await test("X20b versions moved under the question: a restore puts a version at index 0 before Save, and Save writes over no version the player was not over", async () => {
    const ref = "local/801" as const;
    store.clear();
    const two = [{ name: "Sunday", bpm: 90, marks: marks([0, 0], [180, 1]), semitones: 0 }, { name: "Gig take", bpm: 91, marks: marks([0, 0], [180, 1]), semitones: 2 }];
    model.saveScrollVersions(ref, { versions: two, selected: 1 });
    // The player is over Gig take (index 1) and moves the key; the question holds selected 1 and the version it was made over.
    const change = { keeper: "acct-x", ref, draft: { semitones: 5, bpm: null, scrollPercent: 100, notation: "notes" as const, plan: null }, selected: 1, over: model.loadScrollVersions(ref).versions[1] };
    const restored = { name: "Restored", bpm: 80, marks: marks([0, 0], [180, 1]), semitones: 0 };
    model.updateScrollVersions(ref, (current) => ({ versions: [restored, ...current.versions], selected: current.selected === null ? null : current.selected + 1 }));
    const before = model.loadScrollVersions(ref).versions.map((each) => js(each));
    const written = model.saveChange(change);
    const after = model.loadScrollVersions(ref);
    const overwritten = before.filter((each, k) => js(after.versions[k]) !== each && JSON.parse(each).name !== "Gig take").map((each) => JSON.parse(each).name);
    expect(written !== null, "Save was refused");
    expect(overwritten.length === 0, `Save wrote over ${js(overwritten)}: the versions are now ${js(after.versions.map((each) => [each.name, each.semitones]))}`);
    expect(after.selected !== null && after.versions[after.selected]?.semitones === 5, `the version in use is ${js(after.selected === null ? null : after.versions[after.selected])}, not the change`);
  });

  await test("G1 text size (guard): A+ twice then Back asks nothing and stores no draft", async () => {
    await freshPhone();
    await openSong(TRAIN);
    await tap("Larger text", HEADER);
    await tap("Larger text", HEADER);
    await back();
    expect((await dialogs()) === 0, "text size asked");
    expect((await keysLike("leadSheetsSongDraft")).length === 0, `text size stored a draft: ${js(await keysLike("leadSheetsSongDraft"))}`);
  });

  await test("G2 at once (guard): Key plus changes the first chord on screen with no other tap", async () => {
    await freshPhone();
    await openSong(TRAIN);
    const before = await firstChord();
    await keyUp();
    const after = await firstChord();
    expect(before === "G" && after === "G#" || (before === "G" && after === "Ab"), `the first chord went from ${js(before)} to ${js(after)}`);
  });

  await test("G3 App.tsx (guard): no more lines than at this cook's first commit", async () => {
    const lines = (readFileSync(join(root, "src", "App.tsx"), "utf8").match(/\n/g) ?? []).length;
    expect(lines <= APP_LINES_AT_START, `src/App.tsx has ${lines} lines, more than ${APP_LINES_AT_START}`);
  });

  await test("G4 no dead bar styles: no stylesheet in src/ styles the retired Revert/Save bar classes", async () => {
    const retired = /\.(revert-btn|save-btn|song-save|song-line-error)(?![\w-])/g;
    const styled = readdirSync(join(root, "src"), { recursive: true })
      .map(String)
      .filter((file) => file.endsWith(".css"))
      .flatMap((file) => [...readFileSync(join(root, "src", file), "utf8").matchAll(retired)].map((hit) => `${file} ${hit[0]}`));
    expect(styled.length === 0, `still styled: ${js(styled)}`);
  });

  await test("X16 focus kept: Tab and Shift+Tab never move focus out of the question onto the dimmed page", async () => {
    await width(360);
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    await back();
    await asked("Back for the Tab presses");
    const inside: boolean[] = [];
    for (const shift of [true, false, false, false, true, true, true]) {
      const key = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: shift ? 8 : 0 };
      await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
      await site.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
      await settle(100);
      inside.push(await evaluate<boolean>(`!!${QUESTION}?.contains(document.activeElement)`));
    }
    expect(inside.every(Boolean), `focus inside the question after Shift+Tab from the question itself, Tab, Tab, Tab, Shift+Tab, Shift+Tab, Shift+Tab: ${js(inside)}`);
    await answer("Don't save");
  });

  await test("X16-fill the theme's colors: in stage, day and contrast Save is filled with the accent and Don't save with the surface", async () => {
    await width(360);
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    await back();
    await asked("Back for the fills");
    for (const theme of ["stage", "day", "contrast"]) {
      await evaluate(`document.documentElement.dataset.theme = ${js(theme)}; 0`);
      await settle(150);
      const fills = await evaluate<Record<string, string>>(`(() => {
        const token = (name) => { const el = document.createElement("div"); el.style.backgroundColor = "var(" + name + ")"; document.body.append(el); const color = getComputedStyle(el).backgroundColor; el.remove(); return color; };
        const fill = (text) => getComputedStyle([...${QUESTION}.querySelectorAll("button")].find((b) => b.textContent.trim() === text)).backgroundColor;
        return { save: fill("Save"), accent: token("--accent"), drop: fill("Don't save"), surface: token("--surface") };
      })()`);
      expect(fills.save === fills.accent && fills.drop === fills.surface, `in ${theme} the fills are ${js(fills)}`);
    }
    await evaluate(`delete document.documentElement.dataset.theme; 0`);
    await answer("Don't save");
  });

  await test("X17-marks the take itself: Save stores the marks and bpm the take put in the draft, not the even pace", async () => {
    await freshPhone();
    await openSong(TRAIN);
    await openChooser();
    await tap("Learn by user", DIALOG);
    await until(`!!document.querySelector(".teach-bar")`, "the take bar");
    await settle(1200);
    await tap("Done", `document.querySelector(".teach-bar")`);
    const plan = (await parsed(DRAFT(TRAIN)))?.plan;
    expect(Array.isArray(plan?.marks) && plan.marks.length >= 2 && typeof plan.bpm === "number", `Done put ${js(plan)} in the draft`);
    await back();
    await asked("Back after the take");
    await answer("Save");
    const version = (await parsed(VERSIONS(TRAIN)))?.versions?.[0];
    expect(js(version?.marks) === js(plan.marks) && version?.bpm === plan.bpm, `the take's plan ${js(plan)}, the version ${js(version)}`);
  });

  await test("X6b a later move: with the question open, opening another song closes it and keeps the change, which asks when the song is next left", async () => {
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    const moved = await keyName();
    await back();
    await asked("Back");
    await openSong(KETTLE);
    expect((await dialogs()) === 0, `over the next song ${await dialogs()} dialogs are open`);
    expect((await stored(DRAFT(TRAIN))) !== null, "the move dropped the change");
    await openSong(TRAIN);
    expect((await keyName()) === moved, `the song opens in ${await keyName()}, not ${moved}`);
    await back();
    const shown = await asked("Back again");
    expect(shown.title === TRAIN_TITLE, `the question names ${js(shown.title)}`);
    await answer("Don't save");
  });

  await test("X6c two changed songs: A changed, then B changed, then the list asks about B only; A keeps its change and asks when next left", async () => {
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    const movedTrain = await keyName();
    await openSong(KETTLE);
    const first = await asked("the move to the second song");
    expect(first.title === TRAIN_TITLE, `over the second song the question names ${js(first.title)}`);
    await tapOutside();
    expect((await dialogs()) === 0, `after the tap outside ${await dialogs()} dialogs are open`);
    await keyUp();
    await back();
    const second = await asked("Back from the second song");
    expect((await dialogs()) === 1 && second.title === KETTLE_TITLE, `Back from the second song shows ${await dialogs()} dialogs naming ${js(second.title)}`);
    expect((await stored(DRAFT(TRAIN))) !== null, "the first song's change is gone while the second song is asked about");
    await answer("Don't save");
    expect((await stored(DRAFT(KETTLE))) === null && (await stored(DRAFT(TRAIN))) !== null, `after Don't save the drafts are ${js(await keysLike("leadSheetsSongDraft"))}`);
    await openSong(TRAIN);
    expect((await keyName()) === movedTrain, `the first song opens in ${await keyName()}, not ${movedTrain}`);
    await back();
    const third = await asked("Back from the first song");
    expect((await dialogs()) === 1 && third.title === TRAIN_TITLE, `Back from the first song shows ${await dialogs()} dialogs naming ${js(third.title)}`);
    await answer("Don't save");
  });

  await test("X6d history.back() with the question open: the move back to the song closes it and asks nothing there; the change stays and Back asks again", async () => {
    await freshPhone();
    await openSong(TRAIN);
    await keyUp();
    const moved = await keyName();
    await back();
    await asked("Back");
    const versions = await stored(VERSIONS(TRAIN));
    await evaluate(`history.back(); 0`);
    await until(`location.hash === ${js(`#/song/${TRAIN}`)} && !!document.querySelector(".controls .key-name")`, "the move back to the song");
    await settle(300);
    expect((await dialogs()) === 0, `over the song ${await dialogs()} dialogs are open`);
    expect((await keyName()) === moved && (await stored(DRAFT(TRAIN))) !== null && (await stored(VERSIONS(TRAIN))) === versions, `the song reads ${await keyName()} (want ${moved}) with draft ${await stored(DRAFT(TRAIN))}`);
    await back();
    const shown = await asked("Back again");
    expect((await dialogs()) === 1 && shown.title === TRAIN_TITLE, `the question names ${js(shown.title)} with ${await dialogs()} dialogs`);
    await answer("Don't save");
  });

  await test("X11b a refused Save on a pick, then a second pick: the pick waits, the change stays, and once there is room the next pick asks again with no alert and Save keeps both", async () => {
    await freshPhone("#/songs", `localStorage.setItem(${js(VERSIONS(TRAIN))}, ${js(js({ versions: [MINE], selected: 0 }))})`);
    await openSong(TRAIN);
    await keyUp();
    await tap("Original", HEADER);
    await asked("a pick of the original");
    await evaluate(`(() => {
      const real = Storage.prototype.setItem;
      window.__room = () => { Storage.prototype.setItem = real; };
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith("leadSheetsScrollVersions")) throw new DOMException("full", "QuotaExceededError");
        return real.call(this, key, value);
      };
    })()`);
    const before = await stored(VERSIONS(TRAIN));
    await answer("Save");
    const alertIn = () => evaluate<string>(`[...(${QUESTION}?.querySelectorAll("[role=alert]") ?? [])].map((el) => el.textContent.trim()).join(" | ")`);
    expect((await question()) !== null && (await alertIn()) === REFUSAL, `after a refused Save the question is ${js(await question())} with the alert ${js(await alertIn())}`);
    expect((await stored(VERSIONS(TRAIN))) === before && (await chip()) === "My version" && (await stored(DRAFT(TRAIN))) !== null, `the refused Save moved the pick or lost the change: pill ${js(await chip())}`);
    await evaluate(`window.__room(); 0`);
    await tapOutside();
    expect((await dialogs()) === 0 && (await chip()) === "My version", `after a tap outside ${await dialogs()} dialogs, pill ${js(await chip())}`);
    await tap("Original", HEADER);
    await asked("the second pick");
    expect((await alertIn()) === "", `the second pick shows the old alert ${js(await alertIn())}`);
    await answer("Save");
    const saved = await parsed(VERSIONS(TRAIN));
    expect(saved?.versions?.length === 1 && saved.versions[0].semitones === 2 && saved.selected === null && (await chip()) === "Original", `after Save: ${js(saved)}, pill ${js(await chip())}`);
    expect((await keysLike("leadSheetsSongDraft")).length === 0, `drafts are stored: ${js(await keysLike("leadSheetsSongDraft"))}`);
  });

  await test("X21 drafts key full: a change the phone cannot store as a draft still asks on Back, survives a tap outside, and Save keeps it", async () => {
    await freshPhone();
    await evaluate(FULL_FOR_DRAFTS);
    await openSong(TRAIN);
    const start = await keyName();
    await keyUp();
    const moved = await keyName();
    expect(moved !== start && (await keysLike(DRAFT(TRAIN))).length === 0, `the key reads ${moved} from ${start} with drafts ${js(await keysLike(DRAFT(TRAIN)))}`);
    await back();
    const shown = await asked("Back with the drafts key full");
    expect(shown.title === TRAIN_TITLE, `the question names ${js(shown.title)}`);
    await tapOutside();
    await openSong(TRAIN);
    expect((await keyName()) === moved, `after a tap outside the song opens in ${await keyName()}, not ${moved}`);
    await back();
    await asked("Back after a tap outside with the drafts key full");
    await answer("Save");
    const saved = await parsed(VERSIONS(TRAIN));
    expect((await dialogs()) === 0 && saved?.versions?.[0]?.semitones === 1 && saved.selected === 0, `Save stored ${js(saved)} with ${await dialogs()} dialogs open`);
    await openSong(TRAIN);
    expect((await keyName()) === moved, `after Save the song opens in ${await keyName()}, not ${moved}`);
  });

  await test("X21b drafts key full, then deleted: a changed song deleted from More opens no question", async () => {
    await freshPhone();
    await evaluate(FULL_FOR_DRAFTS);
    await openSong(KITE);
    await keyUp();
    await back();
    await asked("leaving the song before the delete");
    await escape();
    await openSong(KITE);
    await tap("More", HEADER);
    await tap("Delete");
    await until(`!!document.querySelector("[role=alertdialog] button.is-danger")`, "the Delete sheet");
    await evaluate(`document.querySelector("[role=alertdialog] button.is-danger").click()`);
    await until(`location.hash === "#/songs"`, "the list after Delete");
    await settle(400);
    expect((await dialogs()) === 0, `${await dialogs()} dialogs are open after the delete`);
  });

  await test("X21c signed-out drafts key full, then a sign-in: the held change stays the signed-out player's and never reaches the account", async () => {
    await site.send("Network.clearBrowserCookies");
    await freshPhone();
    await evaluate(FULL_FOR_VERSIONS.replace(`String(key).startsWith("leadSheetsScrollVersions")`, `String(key) === ${js(DRAFT(TRAIN))}`));
    await openSong(TRAIN);
    const was = await keyName();
    await keyUp();
    const moved = await keyName();
    expect(moved !== was && (await stored(DRAFT(TRAIN))) === null, `the key reads ${moved} from ${was} with the signed-out draft ${js(await stored(DRAFT(TRAIN)))}`);
    await back();
    await asked("Back signed out with the signed-out drafts key full");
    await escape();
    await signInHere(sam);
    await openSong(TRAIN);
    expect((await keyName()) === was, `signed in as ${sam.name} the song shows ${await keyName()}, not ${was}`);
    await back();
    expect((await dialogs()) === 0, `signed in as ${sam.name}, leaving the song opened ${await dialogs()} dialogs`);
    expect((await stored(DRAFT(TRAIN, sam.userId))) === null, `${sam.name}'s draft key holds ${await stored(DRAFT(TRAIN, sam.userId))}`);
    await signOutHere();
    await openSong(TRAIN);
    expect((await keyName()) === moved, `signed out again the song shows ${await keyName()}, not ${moved}`);
    await back();
    await asked("Back signed out again");
    await answer("Save");
    const saved = await parsed(VERSIONS(TRAIN));
    expect((await dialogs()) === 0 && saved?.versions?.[0]?.semitones === 1 && saved.selected === 0, `Save stored ${js(saved)} with ${await dialogs()} dialogs open`);
    expect((await keysLike(DRAFT(TRAIN))).length === 0, `drafts left after Save: ${js(await keysLike(DRAFT(TRAIN)))}`);
  });

  const late = await (async () => {
    sam.cookie = (await sessionFor(sam)).cookie; // setup: X21c signed Sam out on the server, so Sam signs in again by password
    const tess = await passwordPlayer(base, origin, "Tess Late", "tesslate");
    const bandId = (await tess.call("/api/bands/create", { name: "The Late Trains" })).body.bandId as string;
    const code = (await tess.call("/api/codes", { kind: "band", bandId })).body.code as string;
    if ((await sam.call("/api/bands/join", { code })).status !== 200) throw new Failed("Sam could not join the band");
    const shared = await tess.call("/api/bands/library/share-song", { bandId, song: { chordpro: chart("Lantern Mile", "D", 88, ["[D]Lantern on the [G]long mile [D]home", "[G]Carry it [A]on for the [D]road"]) }, choice: "public", localId: null }, { "x-song-shape": "chordpro" });
    const songId = shared.body.songId as string;
    const setlistId = (await tess.call("/api/bands/library/share-setlist", { bandId, name: "Late Set", songIds: [songId], tags: [], choice: "public", localId: null })).body.setlistId as string;
    const planned = await tess.call("/api/bands/gig/plan", { bandId, setlistId, name: "Late Show", date: new Date().toISOString().slice(0, 10), lineup: [tess.userId, sam.userId], leader: tess.userId });
    if (shared.status !== 200 || planned.status !== 200) throw new Failed(`the band setup answered ${shared.status} and ${planned.status}`);
    return { bandId, songId, gigId: planned.body.gig.gigId as string, title: "Lantern Mile" };
  })();
  const SHEET_OF = (title: string) => `document.querySelector(".sheet .sheet-name")?.textContent?.includes(${js(title)})`;

  const ways = [
    { id: "X22", name: "a typed band song address", hash: `#/band/${late.bandId}/song/${late.songId}` },
    { id: "X22-gig", name: "a gig link", hash: `#/gig/${late.bandId}/${late.gigId}/0` },
  ];
  for (const way of ways) {
    await test(`${way.id} a song that loads late: a changed own song left by ${way.name} keeps the question open once that song shows, until the player answers`, async () => {
      await signedInPhone(sam);
      await go(`#/band/${late.bandId}?s=songs`, `document.querySelectorAll(".band-library-songs li").length === 1`);
      await openSong(TRAIN);
      await keyUp();
      await go(way.hash, SHEET_OF(late.title));
      await settle(600);
      const shown = await question();
      if (!expect(shown?.title === TRAIN_TITLE, `after ${way.name} loaded its song the question reads ${js(shown)}`)) return;
      await tapOutside();
      expect((await dialogs()) === 0 && (await stored(DRAFT(TRAIN, sam.userId))) !== null, `a tap outside over ${way.name} left ${await dialogs()} dialogs and draft ${await stored(DRAFT(TRAIN, sam.userId))}`);
      await openSong(TRAIN);
      await back();
      await asked(`Back after ${way.name}`);
      await answer("Don't save");
    });
  }

  await test("X22b a band song link that never loads: the question stays over it with no blank page; a typed address to another song then closes it and keeps the change", async () => {
    await signedInPhone(sam);
    await openSong(TRAIN);
    await keyUp();
    await go(`#/band/${late.bandId}/song/song_gone`);
    await settle(900);
    const shown = await question();
    expect(shown?.title === TRAIN_TITLE, `over the song that never loads the question reads ${js(shown)}`);
    expect((await evaluate<number>(`document.body.innerText.trim().length`)) > 0, "the page behind the question is blank");
    await go(`#/song/${KETTLE}`, `!!document.querySelector(".controls .key-name")`);
    await settle(300);
    expect((await dialogs()) === 0, `over the next song ${await dialogs()} dialogs are open`);
    expect((await stored(DRAFT(TRAIN, sam.userId))) !== null, "the move off the page dropped the change");
    await openSong(TRAIN);
    await back();
    await asked("Back after the move off the page");
    await answer("Don't save");
  });

  /** The question is on screen and its box holds still for ten frames, at the address `hash`. */
  const steady = (hash: string, what: string) =>
    until(`location.hash === ${js(hash)} && new Promise((done) => {
      const box = () => { const d = ${QUESTION}; const r = d?.getClientRects().length ? d.getBoundingClientRect() : null; return r && !d.getAnimations({ subtree: true }).length ? [r.left, r.top, r.width, r.height].join() : null; };
      const first = box();
      let frames = 0;
      const tick = () => { const now = box(); if (!first || now !== first) return done(false); if (++frames === 10) return done(true); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    })`, `the question to hold still over ${what}`);
  const MEMBERS = `#/band/${late.bandId}?s=members`;
  /** Leave a changed own song by typing `hash`; the band page lands on its members section and the question holds over it. */
  async function leaveByTyping(hash: string) {
    await openSong(TRAIN);
    await keyUp();
    await evaluate(`location.hash = ${js(hash)}; 0`);
    await steady(MEMBERS, `the band page typed as ${hash}`);
    const shown = await question();
    expect(shown?.title === TRAIN_TITLE, `over ${MEMBERS} the question reads ${js(shown)}`);
  }
  for (const [id, label, hash] of [
    ["X23 typed-band-plain", "#/band/<id> with no query", `#/band/${late.bandId}`],
    ["X23 typed-band-with-query", "#/band/<id>?s=members", MEMBERS],
    ["X23 typed-band-slash", "#/band/<id>/ with a trailing slash", `#/band/${late.bandId}/`],
  ] as const) {
    await test(`${id}: a changed own song left by typing ${label} keeps the question open after the band page settles its address, until the player answers`, async () => {
      await signedInPhone(sam);
      await leaveByTyping(hash);
      await answer("Don't save");
      expect((await dialogs()) === 0 && (await keysLike(DRAFT(TRAIN))).length === 0, `Don't save over the band page left ${await dialogs()} dialogs and drafts ${js(await keysLike(DRAFT(TRAIN)))}`);
    });
  }

  await test("X23 query-only-rewrite-is-same-screen: a same-screen replace that only changes the query keeps the question; a move to another screen then closes it and keeps the change", async () => {
    await signedInPhone(sam);
    await leaveByTyping(MEMBERS);
    const songs = `#/band/${late.bandId}?s=songs`;
    await evaluate(`location.replace(${js(songs)}); 0`);
    await steady(songs, "the band page's songs section");
    await go("#/bands", `!document.querySelector(".band-page")`);
    await until(`!${QUESTION}`, "the move to #/bands to close the question");
    expect((await stored(DRAFT(TRAIN, sam.userId))) !== null, "the move to another screen dropped the change");
    await openSong(TRAIN);
    await back();
    await asked("Back after the move to another screen");
    await answer("Don't save");
  });

  await test("X23 leave-to-other-screen: a changed own song left by typing #/bands asks and the question holds until the player answers", async () => {
    await signedInPhone(sam);
    await openSong(TRAIN);
    await keyUp();
    await evaluate(`location.hash = "#/bands"; 0`);
    await steady("#/bands", "#/bands");
    await tapOutside();
    expect((await dialogs()) === 0 && (await stored(DRAFT(TRAIN, sam.userId))) !== null, `a tap outside over #/bands left ${await dialogs()} dialogs and draft ${await stored(DRAFT(TRAIN, sam.userId))}`);
    await openSong(TRAIN);
    await back();
    await asked("Back after the tap outside");
    await answer("Don't save");
  });

  await test("X23 views-typed-band-plain: the question holds over the rewritten band address at 360, 390, 768, 1024, 1280 and 1440 px", async () => {
    await signedInPhone(sam);
    try {
      for (const pixels of [360, 390, 768, 1024, 1280, 1440]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width: pixels, height: pixels < 768 ? 740 : 900, deviceScaleFactor: pixels < 768 ? 2 : 1, mobile: pixels < 768 });
        const before = problems.length;
        await leaveByTyping(`#/band/${late.bandId}`).catch((error) => void problems.push(error instanceof Error ? error.message : String(error)));
        for (let i = before; i < problems.length; i += 1) problems[i] = `at ${pixels} px ${problems[i]}`;
        if (!(await question())) {
          await openSong(TRAIN);
          await back();
          await asked(`Back at ${pixels} px`);
        }
        await answer("Don't save");
      }
    } finally {
      await width(360);
    }
  });

  await test("no page errors", async () => {
    const errors = await evaluate<string[]>("window.__errors ?? []");
    expect(errors.length === 0, errors.join("; "));
  });
} finally {
  await noSignal(false).catch(() => undefined);
  await site.close();
  await worker.dispose();
}

if (failures) {
  console.error(`${failures} case(s) failed`);
  process.exit(1);
}
console.log("save-on-exit ok: no bar, the question on every way out, Save and Don't save, Live, locks, accounts and stored bytes");
